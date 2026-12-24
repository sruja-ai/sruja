import type { EffectCallback } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { hookSlots } from '../testing/hookSlots.ts'
import { Dialog } from './Dialog.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useRef: (initial: unknown) => active ? active.slot(() => ({ current: initial })) : react.useRef(initial),
    useEffect: (effect: EffectCallback, deps?: React.DependencyList) => {
      if (active) active.effect(effect, deps)
      else react.useEffect(effect, deps)
    },
  }
})

// Node has no layout or focus model. Supply the DOM state read by the dialog and
// let its real event handlers choose which element receives focus.
class FocusTarget extends EventTarget {
  controls: FocusTarget[] = []
  first: FocusTarget | null = null
  parentDialog: FocusTarget | null = null
  isConnected = true
  disabled = false
  inert = false
  rendered = true
  visibility = 'visible'
  tabIndex = 0
  explicitTabIndex = false
  isContentEditable = false

  private page: FocusPage

  constructor(page: FocusPage) {
    super()
    this.page = page
  }

  focus() {
    if (!this.isConnected || this.disabled || !this.rendered) return
    this.page.activeElement = this
    const event = new Event('focusin')
    Object.defineProperty(event, 'target', { value: this })
    ;(this.parentDialog ?? this).dispatchEvent(event)
  }

  menu: FocusTarget | null = null
  querySelector(selector: string) { return selector === '[role="menu"]' ? this.menu : this.first }
  querySelectorAll() { return this.controls }
  contains(target: FocusTarget | null) { return target === this || target?.parentDialog === this }
  matches(selector: string) { return selector === ':disabled' && this.disabled }
  closest(selector: string) {
    if (selector === '[inert]') return this.inert ? this : null
    return selector === '.dialog' ? this.parentDialog : null
  }

  hasAttribute(attribute: string) { return attribute === 'tabindex' && this.explicitTabIndex }
  getClientRects() { return this.rendered ? [{}] : [] }
}

class Radio extends FocusTarget {
  type = 'radio'
  name = 'format'
  form: object | null = null
  checked = false
}

class TextBox extends FocusTarget {
  value = ''
}

class FocusPage extends EventTarget {
  body = new FocusTarget(this)
  documentElement = new FocusTarget(this)
  activeElement: FocusTarget | null = this.body
}

type Around = Record<'onInput' | 'onPointerDown' | 'onPointerUp' | 'onMouseDown' | 'onClick', (event: object) => void>
type Card = {
  role: string
  ref: { current: FocusTarget | null }
  onKeyDown: (event: { key: string; shiftKey: boolean; currentTarget: FocusTarget; preventDefault: () => void; stopPropagation: () => void }) => void
}

const disposals: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.unstubAllGlobals()
})

function fixture(page = new FocusPage()) {
  const opener = new FocusTarget(page)
  const outside = new FocusTarget(page)
  const card = new FocusTarget(page)
  const hooks = hookSlots()
  let reportChange = () => {}
  vi.stubGlobal('MutationObserver', class {
    constructor(report: () => void) { reportChange = report }
    observe() {}
    disconnect() { reportChange = () => {} }
  })
  vi.stubGlobal('document', page)
  vi.stubGlobal('Node', FocusTarget)
  vi.stubGlobal('Element', FocusTarget)
  vi.stubGlobal('HTMLElement', FocusTarget)
  vi.stubGlobal('HTMLInputElement', Radio)
  vi.stubGlobal('HTMLTextAreaElement', TextBox)
  vi.stubGlobal('getComputedStyle', (target: FocusTarget) => ({ visibility: target.visibility }))
  disposals.push(hooks.dispose)
  opener.focus()

  function add<T extends FocusTarget>(target: T) {
    target.parentDialog = card
    card.controls.push(target)
    return target
  }

  const control = (traits: Partial<FocusTarget> = {}) => add(Object.assign(new FocusTarget(page), traits))
  const radio = (traits: Partial<Radio> = {}) => add(Object.assign(new Radio(page), traits))
  const textBox = () => add(new TextBox(page))
  const closeButton = control()
  let dialog: Card | undefined
  let around: Around | undefined
  let closed = false
  const dismiss = (focusAfterRemoval: FocusTarget | null = page.body) => {
    closed = true
    card.isConnected = false
    for (const target of card.controls) target.isConnected = false
    if (card.contains(page.activeElement)) page.activeElement = focusAfterRemoval
    if (dialog) dialog.ref.current = null
    hooks.dispose()
  }

  const draw = (onClose = () => dismiss(), staysOpen = false) => {
    const jsx = vi.mocked(jsxDEV)
    jsx.mockClear()
    function Sheet() {
      hooks.reset()
      active = hooks
      try {
        return Dialog({ title: 'Choose a format', onClose, staysOpen, children: null })
      } finally {
        active = undefined
      }
    }
    renderToStaticMarkup(<Sheet />)
    dialog = jsx.mock.calls.map(([, props]) => props as Card).find(({ role }) => role === 'dialog')
    if (!dialog) throw new Error('Missing dialog')
    around = jsx.mock.calls.map(([, props]) => props as Around & { className?: string }).find(({ className }) => className === 'dialog')
    dialog.ref.current = card
    hooks.commit()
  }

  function key(key: string, shiftKey = false) {
    page.dispatchEvent(new Event('keydown'))
    const event = { key, shiftKey, currentTarget: card, preventDefault: vi.fn(), stopPropagation: vi.fn() }
    if (!dialog) throw new Error('Open the dialog before pressing a key')
    dialog.onKeyDown(event)
    return event
  }

  function press(target: FocusTarget) {
    const event = new Event('pointerdown')
    Object.defineProperty(event, 'target', { value: target })
    page.dispatchEvent(event)
  }

  function type(box: TextBox, text: string) {
    box.value = text
    around!.onInput({ target: box })
  }

  /** Presses at `from` and lets go at `to`. The dimmed area around the card is `beside`. */
  function drag(from: FocusTarget, to = from) {
    const beside = { currentTarget: outside, preventDefault: vi.fn() }
    press(from)
    around!.onPointerDown({ ...beside, target: from })
    around!.onMouseDown({ ...beside, target: from })
    if (!beside.preventDefault.mock.calls.length && from === outside) page.activeElement = page.body
    around!.onPointerUp({ ...beside, target: to })
    // A click on two places goes to what holds both.
    around!.onClick({ ...beside, target: from === to ? from : outside })
  }

  /** Takes a control out of the card, or disables it. The browser then has the focus on the page. */
  function takeAway(target: FocusTarget, how: 'removed' | 'disabled', focused: FocusTarget | null = page.body) {
    if (how === 'removed') target.isConnected = false
    else target.disabled = true
    page.activeElement = focused
    reportChange()
  }

  return { takeAway, type, drag, textBox, page, opener, outside, card, closeButton, control, radio, draw, key, press, dismiss, isClosed: () => closed }
}

it('focuses the preferred control and cancels with Escape, returning to the opener', () => {
  const dialog = fixture()
  const field = dialog.control()
  dialog.card.first = field
  const close = vi.fn(() => dialog.dismiss())
  dialog.draw(close)
  expect(dialog.page.activeElement).toBe(field)

  const typing = dialog.key('a')
  expect(typing.preventDefault).not.toHaveBeenCalled()
  expect(typing.stopPropagation).toHaveBeenCalled()
  expect(dialog.isClosed()).toBe(false)

  dialog.press(field)
  const escape = dialog.key('Escape')
  expect(escape.preventDefault).toHaveBeenCalled()
  expect(escape.stopPropagation).toHaveBeenCalled()
  expect(dialog.isClosed()).toBe(true)
  expect(dialog.page.activeElement).toBe(dialog.opener)
  dialog.press(dialog.outside)
  expect(close).toHaveBeenCalledOnce()
})

it('falls back to the card when the preferred control cannot receive focus', () => {
  const dialog = fixture()
  dialog.card.first = dialog.control({ disabled: true })
  dialog.draw()
  expect(dialog.page.activeElement).toBe(dialog.card)
  dialog.key('Tab', true)
  expect(dialog.page.activeElement).toBe(dialog.closeButton)
})

it('wraps in both directions in tab order and skips unavailable controls', () => {
  const dialog = fixture()
  dialog.control({ disabled: true })
  dialog.control({ inert: true })
  dialog.control({ rendered: false })
  dialog.control({ visibility: 'hidden' })
  dialog.control({ tabIndex: -1, explicitTabIndex: true, isContentEditable: true })
  dialog.control({ tabIndex: -1 })
  const later = dialog.control({ tabIndex: 2 })
  const first = dialog.control({ tabIndex: 1 })
  const samePriority = dialog.control({ tabIndex: 2 })
  const editor = dialog.control({ tabIndex: -1, isContentEditable: true })
  dialog.draw()
  expect(dialog.page.activeElement).toBe(dialog.card)

  for (const stop of [first, later, samePriority, dialog.closeButton, editor, first]) {
    expect(dialog.key('Tab').preventDefault).toHaveBeenCalled()
    expect(dialog.page.activeElement).toBe(stop)
  }
  for (const stop of [editor, dialog.closeButton, samePriority, later, first]) {
    dialog.key('Tab', true)
    expect(dialog.page.activeElement).toBe(stop)
  }
})

it('uses the checked radio in each group and enters unchecked groups from the direction of travel', () => {
  const dialog = fixture()
  const first = dialog.radio()
  const second = dialog.radio({ checked: true })
  const separateForm = dialog.radio({ form: {} })
  const unnamed = dialog.radio({ name: '' })
  dialog.draw()

  for (const stop of [dialog.closeButton, second, separateForm, unnamed, dialog.closeButton]) {
    dialog.key('Tab')
    expect(dialog.page.activeElement).toBe(stop)
  }

  second.checked = false
  dialog.key('Tab')
  expect(dialog.page.activeElement).toBe(first)
  separateForm.focus()
  dialog.key('Tab', true)
  expect(dialog.page.activeElement).toBe(second)
})

it('recovers when the focused control disappears and when there are no remaining tab stops', () => {
  const dialog = fixture()
  const field = dialog.control()
  const last = dialog.control()
  dialog.card.first = field
  dialog.draw()
  expect(dialog.page.activeElement).toBe(field)
  field.isConnected = false
  dialog.card.controls = [dialog.closeButton, last]
  dialog.page.activeElement = dialog.page.body
  dialog.key('Tab', true)
  expect(dialog.page.activeElement).toBe(last)

  last.disabled = true
  dialog.closeButton.disabled = true
  dialog.key('Tab')
  expect(dialog.page.activeElement).toBe(dialog.card)
  dialog.key('Tab', true)
  expect(dialog.page.activeElement).toBe(dialog.card)
})

it.each(['removed', 'disabled'] as const)('takes the focus to the card when the control that had it is %s', (how) => {
  const dialog = fixture()
  const stop = dialog.control()
  dialog.draw()
  stop.focus()
  dialog.takeAway(stop, how)
  expect(dialog.page.activeElement).toBe(dialog.card)
})

it('leaves the focus alone when another control changes, something else took it, or the dialog is gone', () => {
  const dialog = fixture()
  const [stop, other] = [dialog.control(), dialog.control()]
  dialog.draw()
  stop.focus()
  dialog.takeAway(other, 'removed', stop)
  expect(dialog.page.activeElement).toBe(stop)

  // A press on the page behind leaves the control where it was.
  dialog.takeAway(other, 'removed', dialog.page.body)
  expect(dialog.page.activeElement).toBe(dialog.page.body)

  dialog.takeAway(stop, 'removed', dialog.outside)
  expect(dialog.page.activeElement).toBe(dialog.outside)

  dialog.dismiss()
  dialog.takeAway(stop, 'removed')
  expect(dialog.page.activeElement).toBe(dialog.page.body)
})

it('closes on a press beside the card and gives the focus back, by the current dismissal action', () => {
  const dialog = fixture()
  const previous = vi.fn()
  dialog.draw(previous)
  dialog.draw()
  dialog.drag(dialog.outside)
  expect(dialog.isClosed()).toBe(true)
  expect(dialog.page.activeElement).toBe(dialog.opener)
  expect(previous).not.toHaveBeenCalled()
})

it('stays open on a press in the card, and on a drag that begins or ends in it', () => {
  const dialog = fixture()
  const field = dialog.control()
  dialog.draw()
  dialog.drag(field)
  dialog.drag(field, dialog.outside)
  dialog.drag(dialog.outside, field)
  expect(dialog.isClosed()).toBe(false)
})

it('stays open on a press beside the card once text was typed, with the focus in it, and Escape still closes it', () => {
  const dialog = fixture()
  const box = dialog.textBox()
  dialog.draw()
  box.focus()
  dialog.type(box, 'Orders')
  // The same box now shows another step of the sheet, which keeps the text.
  dialog.type(box, '')
  dialog.drag(dialog.outside)
  expect(dialog.isClosed()).toBe(false)
  expect(dialog.page.activeElement).toBe(dialog.card)

  dialog.key('Escape')
  expect(dialog.isClosed()).toBe(true)
  expect(dialog.page.activeElement).toBe(dialog.opener)
})

it('closes on a press beside the card where only a choice was made', () => {
  const dialog = fixture()
  dialog.draw()
  dialog.type(Object.assign(dialog.radio(), { value: 'png' }), 'png')
  dialog.drag(dialog.outside)
  expect(dialog.isClosed()).toBe(true)
})

it('stays open on a press beside the card where the sheet asks for it, and on one that closes a menu in it', () => {
  const asked = fixture()
  asked.draw(undefined, true)
  asked.drag(asked.outside)
  expect(asked.isClosed()).toBe(false)
  asked.key('Escape')
  expect(asked.isClosed()).toBe(true)

  const withMenu = fixture()
  withMenu.draw()
  withMenu.card.menu = withMenu.control()
  withMenu.drag(withMenu.outside)
  expect(withMenu.isClosed()).toBe(false)
  withMenu.card.menu = null
  withMenu.drag(withMenu.outside)
  expect(withMenu.isClosed()).toBe(true)
})

it('keeps focus that has already moved elsewhere on keyboard dismissal', () => {
  const dialog = fixture()
  dialog.draw(() => {
    dialog.outside.focus()
    dialog.dismiss()
  })
  dialog.key('Escape')
  expect(dialog.page.activeElement).toBe(dialog.outside)
})

it.each(['document element', 'detached field', 'no active element'])('returns focus when the page reports %s after removal', (reported) => {
  const dialog = fixture()
  const field = dialog.control()
  dialog.card.first = field
  const focusAfterRemoval = reported === 'document element' ? dialog.page.documentElement : reported === 'detached field' ? field : null
  dialog.draw(() => dialog.dismiss(focusAfterRemoval))
  dialog.key('Escape')
  expect(dialog.page.activeElement).toBe(dialog.opener)
})

it('handles a removed opener and lets a replacement opener recover focus on the next visit', () => {
  const dialog = fixture()
  dialog.draw()
  dialog.opener.isConnected = false
  dialog.key('Escape')
  expect(dialog.page.activeElement).toBe(dialog.page.body)

  const nextDialog = fixture(dialog.page)
  nextDialog.draw()
  nextDialog.key('Escape')
  expect(nextDialog.page.activeElement).toBe(nextDialog.opener)
})
