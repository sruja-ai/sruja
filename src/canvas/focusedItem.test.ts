import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { deferToFocusedItem, endTyping, fieldLeftUntold, finishEditing, focusStays, keepItemFocus } from './focusedItem.ts'

/*
 * Whether the element a key landed on takes it before the canvas does, and where the focus ends up
 * after Escape and an inline edit. A page is not asked: the elements are fakes that answer the same
 * selectors a page's do, and the Element global is stubbed with their class so the handlers'
 * instanceof question is answered the way a page answers it. The selection is the real store's —
 * the one thing these handlers move. The keys themselves are pressed by the Playwright smoke
 * suites; what is asked here is the deciding, which a page cannot be asked one key at a time.
 */

const NODE = '.react-flow__node'
const EDGE = '.react-flow__edge'

/** A page element that answers the selectors it is given, carries a data-id, and sits inside another element. */
class FakeElement {
  focus = vi.fn()
  blur = vi.fn()
  readonly answers: string[]
  readonly id: string | null
  readonly inside: FakeElement | null
  constructor(answers: string[], id: string | null = null, inside: FakeElement | null = null) {
    this.answers = answers
    this.id = id
    this.inside = inside
  }
  matches(selector: string): boolean {
    return selector.split(',').some((one) => this.answers.includes(one.trim()))
  }
  getAttribute(name: string): string | null {
    return name === 'data-id' ? this.id : null
  }
  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this
    return this.inside === null ? null : this.inside.closest(selector)
  }
}

/** A block wrapper on the canvas: it has the class and the data-id a real one carries. */
const node = (id: string | null): FakeElement => new FakeElement([NODE, `${NODE}[data-id]`], id)

/** A connection on the canvas: it has the class and the data-id a real one carries. */
const edge = (id: string): FakeElement => new FakeElement([EDGE, `${EDGE}[data-id]`], id)

/** A key press as the handlers read it: which key, on which element, with Shift held or not. */
const press = (key: string, target: FakeElement | null, shiftKey = false) => {
  const event = { key, shiftKey, target, stopPropagation: vi.fn() }
  return { event: event as unknown as KeyboardEvent, stopped: event.stopPropagation }
}

/** The input an inline edit is made in, inside the block given or none. */
const editInput = (block: FakeElement | null): HTMLInputElement => new FakeElement(['input'], null, block) as unknown as HTMLInputElement

/** The selection the handlers decide against, and the tool the arrows ask about. */
const selecting = (nodes: string[], edges: string[] = []): void => useUi.setState({ selected: { nodes, edges }, tool: 'select' })

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement)
  selecting([], [])
})
afterEach(() => vi.unstubAllGlobals())

describe('deferToFocusedItem', () => {
  it('leaves the key with the page when it landed on nothing the canvas owns', () => {
    expect(deferToFocusedItem(press('Enter', null).event, useUi.getState())).toBe(false)
    expect(deferToFocusedItem(press('Enter', new FakeElement(['button'])).event, useUi.getState())).toBe(false)
  })

  it('keeps an arrow for a control inside a block wrapper, so moving a badge does not nudge the block', () => {
    const badgeInWrapper = new FakeElement(['button'], null, node('svc1'))

    expect(deferToFocusedItem(press('ArrowLeft', badgeInWrapper).event, useUi.getState())).toBe(true)
    expect(deferToFocusedItem(press('ArrowLeft', new FakeElement(['button'])).event, useUi.getState())).toBe(false)
    // An activation key is the control's own, wrapper or not.
    expect(deferToFocusedItem(press('Enter', badgeInWrapper).event, useUi.getState())).toBe(false)
  })

  it('asks nothing of an item that carries no id', () => {
    expect(deferToFocusedItem(press('Enter', node(null)).event, useUi.getState())).toBe(false)
  })

  it('leaves Enter and Space with the page for a block that is not selected, and for a connection either way', () => {
    expect(deferToFocusedItem(press('Enter', node('svc1')).event, useUi.getState())).toBe(true)

    selecting(['svc1'])
    expect(deferToFocusedItem(press('Enter', node('svc1')).event, useUi.getState())).toBe(false)
    expect(deferToFocusedItem(press(' ', node('svc1')).event, useUi.getState())).toBe(false)

    selecting([], ['svc1->db1'])
    expect(deferToFocusedItem(press('Enter', edge('svc1->db1')).event, useUi.getState())).toBe(true)
  })

  it('leaves F2 with a connection, which has no rename of its own', () => {
    expect(deferToFocusedItem(press('F2', edge('svc1->db1')).event, useUi.getState())).toBe(true)
  })

  it('takes F2 for a block, and first makes that block the one selection', () => {
    // Two blocks stand selected: the rename must not edit a previous selection.
    selecting(['other1', 'other2'])
    expect(deferToFocusedItem(press('F2', node('svc1')).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })

    // The one block already selected is the one the rename is of.
    selecting(['svc1'])
    expect(deferToFocusedItem(press('F2', node('svc1')).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })
  })

  it('selects the item a menu is about to open on, when it is not selected already', () => {
    expect(deferToFocusedItem(press('ContextMenu', node('svc1')).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })

    selecting([])
    expect(deferToFocusedItem(press('ContextMenu', edge('svc1->db1')).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: [], edges: ['svc1->db1'] })
  })

  it('leaves a selection that is already on the item, and takes Shift+F10 as the menu, not the raw F10', () => {
    selecting(['svc1'])
    expect(deferToFocusedItem(press('ContextMenu', node('svc1')).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })

    // Shift+F10 is the menu the keyboard offers; F10 alone is the browser's own key, and Shift held
    // with the menu key is the operating system's combination, not ours.
    selecting([])
    expect(deferToFocusedItem(press('F10', node('svc1'), true).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })

    selecting([])
    expect(deferToFocusedItem(press('F10', node('svc2')).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })

    selecting([])
    expect(deferToFocusedItem(press('ContextMenu', node('svc3'), true).event, useUi.getState())).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })
  })

  it('leaves the arrows with the page for a block that is not selected and for a connection, but not while joining', () => {
    expect(deferToFocusedItem(press('ArrowUp', node('svc1')).event, useUi.getState())).toBe(true)

    selecting(['svc1'])
    expect(deferToFocusedItem(press('ArrowUp', node('svc1')).event, useUi.getState())).toBe(false)
    expect(deferToFocusedItem(press('ArrowUp', edge('svc1->db1')).event, useUi.getState())).toBe(true)

    // In the connect tool the arrows are choosing the joinable block, not moving the selection.
    useUi.setState({ tool: 'connect' })
    expect(deferToFocusedItem(press('ArrowUp', node('other1')).event, useUi.getState())).toBe(false)
  })
})

describe('keepItemFocus', () => {
  it('stops the event and puts the focus back on the item the key landed on', () => {
    const item = node('svc1')
    const { event, stopped } = press('Escape', item)

    keepItemFocus(event)

    expect(stopped).toHaveBeenCalledOnce()
    expect(item.focus).toHaveBeenCalledOnce()
  })

  it('gives the focus to the canvas when the key landed on the selection bar', () => {
    const canvas = new FakeElement(['main.app__canvas'])
    const bar = new FakeElement(['.selection-bar'], null, canvas)
    const { event, stopped } = press('Escape', bar)

    keepItemFocus(event)

    expect(stopped).not.toHaveBeenCalled()
    expect(canvas.focus).toHaveBeenCalledOnce()
  })

  it('gives the focus to the Properties tab when a control in the properties of the selection goes with it', () => {
    const tab = { focus: vi.fn() }
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'tab-properties' ? tab : null) })
    const panel = new FakeElement(['[role="tabpanel"][aria-labelledby="tab-properties"]'])
    const link = new FakeElement(['a'], null, panel)

    // With nothing selected the page of the diagram stays, and the control with it.
    keepItemFocus(press('Escape', link).event, { nodes: [], edges: [] })
    expect(tab.focus).not.toHaveBeenCalled()
    keepItemFocus(press('Escape', link).event, { nodes: [], edges: ['e1'] })
    expect(tab.focus).toHaveBeenCalledOnce()
    keepItemFocus(press('Escape', new FakeElement(['button'])).event, { nodes: ['svc1'], edges: [] })
    expect(tab.focus).toHaveBeenCalledOnce()
  })

  it('touches nothing when the key landed on neither, or on no element at all', () => {
    const button = new FakeElement(['button'])
    const onButton = press('Escape', button)
    const onNothing = press('Escape', null)

    keepItemFocus(onButton.event)
    keepItemFocus(onNothing.event)

    expect(onButton.stopped).not.toHaveBeenCalled()
    expect(button.focus).not.toHaveBeenCalled()
    expect(onNothing.stopped).not.toHaveBeenCalled()
  })
})

describe('finishEditing', () => {
  it('ends the edit through its blur, and leaves the focus on the block that held it', () => {
    const block = node('svc1')
    const input = editInput(block)

    finishEditing(input)

    expect(input.blur).toHaveBeenCalledOnce()
    expect(block.focus).toHaveBeenCalledOnce()
  })

  it('ends the edit and puts the focus nowhere when the input sits in no block', () => {
    const input = editInput(null)

    finishEditing(input)

    expect(input.blur).toHaveBeenCalledOnce()
    expect(input.focus).not.toHaveBeenCalled()
  })
})

describe('endTyping', () => {
  /** A field that keeps what it is told, as a page's does. */
  class Told extends FakeElement {
    readonly told: Event[] = []
    dispatchEvent(event: Event) {
      this.told.push(event)
      return true
    }
  }

  beforeEach(() => {
    // Node has the events of a page but not the one a browser tells a field the focus left with.
    vi.stubGlobal('FocusEvent', class extends Event {})
  })

  it('tells the field the focus left with the event a browser sends, and moves the focus nowhere', () => {
    const field = new Told(['input'])

    endTyping(field as unknown as HTMLInputElement)

    expect(field.blur).not.toHaveBeenCalled()
    expect(field.focus).not.toHaveBeenCalled()
    expect(field.told).toHaveLength(1)
    expect(field.told[0]?.type).toBe('focusout')
    expect(field.told[0]?.bubbles).toBe(true)
  })

  it('marks the telling, so a box that closes when it is left can tell it from the focus really moving', () => {
    const field = new Told(['input'])

    endTyping(field as unknown as HTMLInputElement)

    expect(focusStays({ nativeEvent: field.told[0]! })).toBe(true)
    expect(focusStays({ nativeEvent: new Event('focusout') })).toBe(false)
  })

  it('knows a blur of the whole page, where the field stays the active element, from one within the page', () => {
    const blurOf = (active: 'field' | 'another') => {
      const field = Object.assign(new EventTarget(), { ownerDocument: { activeElement: null as EventTarget | null } })
      field.ownerDocument.activeElement = active === 'field' ? field : new EventTarget()
      const nativeEvent = new Event('focusout')
      field.dispatchEvent(nativeEvent)
      return nativeEvent
    }

    expect(focusStays({ nativeEvent: blurOf('field') })).toBe(true)
    expect(focusStays({ nativeEvent: blurOf('another') })).toBe(false)
  })
})

describe('fieldLeftUntold', () => {
  class Field extends EventTarget {
    readonly tagName = 'INPUT'
  }
  const page = { activeElement: null as EventTarget | null }

  beforeEach(() => {
    vi.stubGlobal('document', page)
  })

  const focusedField = () => {
    const field = new Field()
    page.activeElement = field
    return field
  }

  it('names the field the focus left without the browser saying so', () => {
    const field = focusedField()
    expect(fieldLeftUntold(() => (page.activeElement = null))).toBe(field)
  })

  it('names none where the field was told, or kept the focus', () => {
    const field = focusedField()
    expect(
      fieldLeftUntold(() => {
        page.activeElement = null
        field.dispatchEvent(new Event('focusout'))
      }),
    ).toBeNull()
    focusedField()
    expect(fieldLeftUntold(() => {})).toBeNull()
  })
})
