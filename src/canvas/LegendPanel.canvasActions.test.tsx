import type { EffectCallback } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hookSlots } from '../testing/hookSlots.ts'
import { core } from '../packs/core/manifest.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { UiState } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
// The key is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useRef: (initial: unknown) => (active ? active.slot(() => ({ current: initial })) : react.useRef(initial)),
    useEffect: (effect: EffectCallback, deps?: React.DependencyList) => {
      if (active) active.effect(effect, deps)
      else react.useEffect(effect, deps)
    },
  }
})

import { LegendPanel } from './LegendPanel.tsx'

// Node has no layout or focus model. Supply the pieces the panel reads, and let its real
// handlers choose what a press outside it and Escape do to it.
class Piece extends EventTarget {
  isConnected = true
  focus = vi.fn()
  isTrigger = false
  isField = false
  /** A piece that manages its own Escape, as a change of type does, and the surface it sits in, as closest would name it. */
  ownsEscape = false
  owner: Piece | null = null
  private within = new Set<Piece>()

  holds(piece: Piece) {
    this.within.add(piece)
    return piece
  }

  contains(piece: EventTarget | null) {
    return piece === this || this.within.has(piece as Piece)
  }

  closest(selector: string) {
    if (selector === '#legend-trigger' && this.isTrigger) return this
    if (selector === 'input, textarea, select, [contenteditable]:not([contenteditable="false"])' && this.isField) return this
    if (selector === '[data-handles-escape]') return this.ownsEscape ? this : this.owner
    return null
  }
}

class Page extends EventTarget {
  body = new Piece()
  activeElement: Piece = this.body
  trigger = Object.assign(new Piece(), { isTrigger: true })
  /** Nothing over the page by default; a test that needs a surface standing over the key names one here. */
  overThePage: Piece | null = null

  getElementById(id: string) {
    return id === 'legend-trigger' ? this.trigger : null
  }

  querySelector(selector: string) {
    return selector === '.popover, [role="dialog"], [role="menu"]' ? this.overThePage : null
  }
}

const disposals: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.unstubAllGlobals()
})

/** The key drawn once with its hooks run by hand, against the page given. */
function fixture(page = new Page()) {
  const hooks = hookSlots()
  const jsx = vi.mocked(jsxDEV)
  vi.stubGlobal('document', page)
  vi.stubGlobal('Node', Piece)
  vi.stubGlobal('Element', Piece)
  vi.stubGlobal('HTMLElement', Piece)
  disposals.push(hooks.dispose)

  const draw = () => {
    jsx.mockClear()
    hooks.reset()
    active = hooks
    try {
      const markup = renderToStaticMarkup(<LegendPanel />)
      const props = jsx.mock.calls.map(([, item]) => item as Record<string, unknown>).find((item) => item.className === 'legend')
      if (!props) throw new Error('Missing legend')
      const ref = props.ref as { current: Piece | null }
      ref.current = new Piece()
      hooks.commit()
      return { root: ref.current, markup }
    } finally {
      active = undefined
    }
  }

  const press = (piece: Piece) => {
    const event = new Event('pointerdown')
    Object.defineProperty(event, 'target', { value: piece })
    page.dispatchEvent(event)
  }
  const key = (name: string) => keyOn(name, page as unknown as Piece)
  const keyOn = (name: string, piece: Piece) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: name })
    Object.defineProperty(event, 'target', { value: piece })
    page.dispatchEvent(event)
    return event
  }
  const close = () => {
    const button = jsx.mock.calls.map(([, item]) => item as { 'aria-label'?: string; onClick?: () => void }).find((item) => item['aria-label'] === 'Close the legend')
    if (!button?.onClick) throw new Error('Missing close button')
    button.onClick()
  }

  return { page, draw, press, key, keyOn, close, shown: () => useUi.getState().legendShown }
}

/** A system with a service in it, so the key has something to explain. */
const drawn = async () => {
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('svc', 'service')], [], [], [{ id: core.id, version: core.version }]))
}

describe('the key to the diagram, put away again', () => {
  beforeEach(async () => {
    await drawn()
    // Each test starts with the key asked for and nothing else holding the keys, whatever the last one left behind,
    // so a test that stops in the middle does not hand its surfaces to the one after it.
    useUi.setState({ legendShown: true, presenting: null, morePage: null, renaming: null, quickAdd: null, detail: null, exporting: false, removing: null, deleting: null })
  })

  it('carries its name and a close button of its own', () => {
    const { markup } = fixture().draw()
    expect(markup).toContain('aria-labelledby="legend-caption"')
    expect(markup).toContain('id="legend-caption">Legend</h2>')
    expect(markup).toContain('aria-label="Close the legend"')
  })

  it('stands mounted but hidden while the diagram gives it nothing to explain, so the button names something on the page', async () => {
    await useDiagram.getState().open(model([], [], [], [{ id: core.id, version: core.version }]))
    const { markup } = fixture().draw()
    expect(markup).toMatch(/<aside[^>]*class="legend"[^>]*hidden/)
  })

  it('arrives with the focus on it, and is put away with Escape, which gives the focus back to the button that asked for it', () => {
    const legend = fixture()
    const { root } = legend.draw()
    expect(root.focus).toHaveBeenCalledWith({ preventScroll: true })

    const escape = legend.key('Escape')
    expect(escape.defaultPrevented).toBe(true)
    expect(legend.shown()).toBe(false)
    expect(legend.page.trigger.focus).toHaveBeenCalled()
  })

  it('is put away by a press outside it, and not by a press inside it or on the button that owns it', () => {
    const legend = fixture()
    legend.draw()

    legend.press(legend.page.body)
    expect(legend.shown()).toBe(false)

    useUi.setState({ legendShown: true })
    const second = legend.draw()
    legend.press(second.root.holds(new Piece()))
    expect(legend.shown()).toBe(true)

    legend.press(legend.page.trigger)
    expect(legend.shown()).toBe(true)
  })

  it('is put away from its own close button, and the focus goes back to the button that asked for it', () => {
    const legend = fixture()
    legend.draw()

    legend.close()
    expect(legend.shown()).toBe(false)
    expect(legend.page.trigger.focus).toHaveBeenCalled()
  })

  it('stays while the keys belong to a talk, whose Escape leaves the presentation', () => {
    const legend = fixture()
    legend.draw()
    useUi.setState({ presenting: { flowId: 'flow', index: 0, away: null } })

    legend.press(legend.page.body)
    const escape = legend.key('Escape')
    expect(legend.shown()).toBe(true)
    expect(escape.defaultPrevented).toBe(false)
  })

  it('stays while a sheet, a menu or the quick-add box holds the keys, which close first', () => {
    const legend = fixture()
    legend.draw()
    useUi.setState({ morePage: 'shortcuts' })

    legend.key('Escape')
    expect(legend.shown()).toBe(true)

    useUi.setState({ morePage: null, quickAdd: { x: 10, y: 10, query: '' } })
    legend.key('Escape')
    expect(legend.shown()).toBe(true)

    useUi.setState({ quickAdd: null })
    legend.key('Escape')
    expect(legend.shown()).toBe(false)
  })

  it('stays while a menu stands over the page that no flag of the page names', () => {
    const legend = fixture()
    legend.draw()
    const page = legend.page
    page.overThePage = new Piece()

    legend.key('Escape')
    expect(legend.shown()).toBe(true)

    page.overThePage = null
    legend.key('Escape')
    expect(legend.shown()).toBe(false)
  })

  it('stays while the keys are held by a field, and while a name is being typed on the canvas', () => {
    const legend = fixture()
    legend.draw()
    const field = new Piece()
    field.isField = true

    const escape = legend.keyOn('Escape', field)
    expect(legend.shown()).toBe(true)
    expect(escape.defaultPrevented).toBe(false)

    useUi.setState({ renaming: 'svc' })
    legend.key('Escape')
    expect(legend.shown()).toBe(true)

    useUi.setState({ renaming: null })
    legend.key('Escape')
    expect(legend.shown()).toBe(false)
  })

  it('yields the Escape of another surface that manages its own, and keeps its own sheet out of that', () => {
    const legend = fixture()
    const { root } = legend.draw()
    const changeOfType = new Piece()
    changeOfType.ownsEscape = true

    legend.keyOn('Escape', changeOfType)
    expect(legend.shown()).toBe(true)

    // The key's own sheet carries the attribute for the canvas's table; an Escape pressed in the key is the key's.
    const inside = root.holds(new Piece())
    inside.owner = root
    legend.keyOn('Escape', inside)
    expect(legend.shown()).toBe(false)
  })

  it.each([
    ['exporting', true],
    ['removing', { nodes: ['svc'], edges: [] }],
    ['deleting', { kind: 'diagram', diagramId: 'x', name: 'X', diagrams: 1 }],
    ['detail', { kind: 'move', blocks: ['svc'] }],
  ] as const)('stays while the keys are held by the %s surface, and closes once it is away', (flag, held) => {
    const legend = fixture()
    legend.draw()
    useUi.setState({ [flag]: held } as unknown as Partial<UiState>)

    legend.key('Escape')
    expect(legend.shown()).toBe(true)

    useUi.setState({ [flag]: flag === 'exporting' ? false : null } as unknown as Partial<UiState>)
    legend.key('Escape')
    expect(legend.shown()).toBe(false)
  })

  it('is closed from its own close button without taking the keys from a talk', () => {
    const legend = fixture()
    legend.draw()
    useUi.setState({ presenting: { flowId: 'flow', index: 0, away: null } })

    legend.close()
    expect(legend.shown()).toBe(false)
    expect(legend.page.trigger.focus).not.toHaveBeenCalled()
  })
})
