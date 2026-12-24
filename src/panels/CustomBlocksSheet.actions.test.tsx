import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { CustomBlocksSheet } from './CustomBlocksSheet.tsx'
import { changeIdOf, fieldIdOf, OPTIONS_MAX, removeIdOf, SHEET_IDS } from './customBlockDraft.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots(), { ref: true }),
}))

const panel = panelTest(() => renderToStaticMarkup(<CustomBlocksSheet />))

const ledger = { type: 'ledger', label: 'Ledger', colour: '#0E9F8A', category: 'Data', extends: 'database' }
const archive = { type: 'archive', label: 'Archive', colour: '#64748B', category: 'Data', extends: 'fileStore' }

type Control = {
  id?: string
  name?: string
  type?: string
  value?: string
  checked?: boolean
  disabled?: boolean
  role?: string
  'aria-label'?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
  children?: unknown
  onClick: () => void
  onChange: (event: { target: { value?: string; checked?: boolean } }) => void
  onKeyDown: (event: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void
  onSubmit: (event: { preventDefault: () => void }) => void
}

/** The elements of the last draw that were made with `tag`. */
const calls = (tag: string): Control[] => vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => (type === tag ? [props as Control] : []))

/** The control of the last draw with this id. */
function control(tag: string, id: string): Control {
  const found = calls(tag).find((props) => props.id === id)
  if (!found) throw new Error(`Missing ${tag} #${id}`)
  return found
}

/** The button of the last draw by its accessible name. */
function button(name: string | RegExp): Control {
  const found = calls('button').find((props) => {
    const said = props['aria-label'] ?? String(props.children)
    return typeof name === 'string' ? said === name : name.test(said)
  })
  if (!found) throw new Error(`Missing button ${String(name)}`)
  return found
}

/** The ids the sheet asked to give the focus to, in order. */
const focused: string[] = []
const lastFocused = () => focused.at(-1) ?? ''

const changed = (value: string) => ({ target: { value } })
const write = (id: string, value: string) => {
  control('input', id).onChange(changed(value))
  return panel.draw()
}
const choose = (id: string, value: string) => {
  control('select', id).onChange(changed(value))
  return panel.draw()
}
const pick = (group: string, value: string) => {
  const radio = calls('input').find((props) => props.type === 'radio' && props.name === group && props.value === value)
  if (!radio) throw new Error(`Missing radio ${group}=${value}`)
  radio.onChange({ target: {} })
  return panel.draw()
}
const tick = (id: string, checked: boolean) => {
  control('input', id).onChange({ target: { checked } })
  return panel.draw()
}
const press = (name: string | RegExp) => panel.click(name)
/** Save changes pressed, as the form's own submit: Enter in a field does the same. */
const save = () => {
  const form = calls('form')[0]
  if (!form) throw new Error('Missing form')
  form.onSubmit({ preventDefault: vi.fn() })
  return panel.draw()
}
const valueOf = (id: string) => String(control('input', id).value)

it('explains the limits of built-in questions when choosing General', () => {
  panel.draw()
  press('Add a block type')
  const said = choose(fieldIdOf('extends'), 'general-concept')
  expect(said).toContain('<option value="general-concept" selected="">General</option>')
  expect(said).toContain('Built-in questions do not cover this kind. Your team’s policies can.')
  expect(choose(fieldIdOf('extends'), 'service')).not.toContain('Built-in questions do not cover this kind')
})

/** Escape pressed inside the editor form, where it does not reach the dialog card. */
function escapeForm() {
  const form = calls('form')[0]
  if (!form) throw new Error('Missing form')
  form.onKeyDown({ key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() })
  return panel.draw()
}

function escapeOn(finder: () => Control | undefined, what: string) {
  const found = finder()
  if (!found) throw new Error(`Missing ${what}`)
  found.onKeyDown({ key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() })
  return panel.draw()
}
/** Escape pressed on the dialog card, as it is where nothing inside handles it. */
const escapeCard = () => escapeOn(() => calls('div').find((props) => props.role === 'dialog'), 'dialog')
/** Escape pressed inside the question put to a half-written type. */
const escapeQuestion = () => escapeOn(() => calls('div').find((props) => props.role === 'alert'), 'question')

/** A press outside the card, which closes the sheet unless it has something to ask first. */
const pressOutside = () => {
  document.dispatchEvent(new Event('pointerdown'))
  return panel.draw()
}

const sheetOpen = () => useUi.getState().customBlocks
const drawing = () => useDiagram.getState().model
const steps = () => useDiagram.getState().history.past.length

beforeEach(() => {
  panel.reset()
  focused.length = 0
  vi.stubGlobal('HTMLElement', class {})
  // The dialog closes on a press outside its card, and asks these of what was pressed.
  vi.stubGlobal('Node', EventTarget)
  vi.stubGlobal('Element', class {})
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    activeElement: null,
    // Every control stands for itself, and says when it is asked to take the focus.
    getElementById: (id: string) => ({ focus: () => focused.push(id), matches: () => true }),
  }))
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: model() })
  useUi.setState({ customBlocks: true, toasts: [] })
  panel.draw()
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
})

it('opens on its list, takes the focus to the way to add a type, and defines one with a number, a yes-or-no, a choice and a text', () => {
  expect(panel.draw()).toContain('Add a block type')
  expect(lastFocused()).toBe(SHEET_IDS.add)

  press('Add a block type')
  expect(focused).toContain(fieldIdOf('label'))
  write(fieldIdOf('label'), 'Payment ledger')
  choose(fieldIdOf('extends'), 'service')
  expect(valueOf(fieldIdOf('category'))).toBe('')
  pick(fieldIdOf('colour'), '#D2557B')
  pick(fieldIdOf('icon'), 'database')

  press('Add a property')
  write('custom-block-prop-p1-label', 'Settles in')
  expect(calls('input').some((props) => props.type === 'checkbox')).toBe(false)
  choose('custom-block-prop-p1-kind', 'number')
  expect(control('input', 'custom-block-prop-p1-nullable').checked).toBe(true)
  tick('custom-block-prop-p1-nullable', false)

  press('Add a property')
  write('custom-block-prop-p2-label', 'Audited')
  press('Add a property')
  write('custom-block-prop-p3-label', 'Paid with')
  choose('custom-block-prop-p3-kind', 'enum')
  write('custom-block-prop-p3-option-o1', 'Card')
  write('custom-block-prop-p3-option-o2', 'Bank credit')
  press('Add a property')
  write('custom-block-prop-p4-label', 'Note')
  // A property starts as yes or no; this one is made text.
  expect(control('select', 'custom-block-prop-p4-kind').value).toBe('boolean')
  choose('custom-block-prop-p4-kind', 'text')

  expect(steps()).toBe(0)
  save()
  expect(drawing().blocks).toEqual([{
    type: 'paymentLedger', label: 'Payment ledger', icon: 'database', colour: '#D2557B', category: 'Compute', extends: 'service',
    props: [
      { key: 'settlesIn', label: 'Settles in', type: 'number' },
      { key: 'audited', label: 'Audited', type: 'boolean' },
      { key: 'paidWith', label: 'Paid with', type: 'enum', options: [{ value: 'card', label: 'Card' }, { value: 'bankCredit', label: 'Bank credit' }] },
      { key: 'note', label: 'Note', type: 'text' },
    ],
  }])
  expect(steps()).toBe(1)
  // Back on the list, the focus is on the type that was just made.
  expect(panel.draw()).toContain('aria-label="Change Payment ledger"')
  expect(lastFocused()).toBe(changeIdOf('paymentLedger'))

  // The store now lists the new type among the drawing's packs. Opening it and saving it as it is is not refused.
  press('Change Payment ledger')
  expect(useDiagram.getState().packs.at(-1)?.palette?.[0]?.label).toBe('Payment ledger')
  save()
  expect(panel.draw()).toContain('aria-label="Change Payment ledger"')
  expect(steps()).toBe(1)
})

it('changes a saved type where it stood: its id, its drawn blocks and their values stay, in one undo step', () => {
  useDiagram.setState({ model: { ...model([node('pay1', 'paymentLedger', { settlesIn: 3 }), node('db1', 'database')]), blocks: [{ type: 'paymentLedger', label: 'Payment ledger', colour: '#4F6BED', category: 'Payments', extends: 'service', props: [{ key: 'settlesIn', label: 'Settles in', type: 'number' }] }, archive] } })
  panel.draw()
  const before = drawing()
  const history = steps()

  press('Change Payment ledger')
  expect(valueOf(fieldIdOf('label'))).toBe('Payment ledger')
  write(fieldIdOf('label'), 'Settlement ledger')
  pick(fieldIdOf('colour'), '#E08A00')
  write('custom-block-prop-p1-label', 'Settles within')
  save()

  expect(drawing().blocks?.[0]).toEqual({ type: 'paymentLedger', label: 'Settlement ledger', colour: '#E08A00', category: 'Payments', extends: 'service', props: [{ key: 'settlesIn', label: 'Settles within', type: 'number' }] })
  expect(drawing().blocks?.[1]).toEqual(archive)
  expect(drawing().nodes).toEqual(before.nodes)
  expect(steps()).toBe(history + 1)
  expect(lastFocused()).toBe(changeIdOf('paymentLedger'))

  // Saving again without an edit is no step at all.
  press('Change Settlement ledger')
  save()
  expect(steps()).toBe(history + 1)
})

it('refuses what the file would refuse, says it at the field, and moves the focus to the first of it', () => {
  useDiagram.setState({ model: { ...model(), blocks: [ledger] } })
  const history = steps()
  press('Add a block type')
  write(fieldIdOf('label'), 'LEDGER')
  press('Add a property')
  write('custom-block-prop-p1-label', 'Speed')
  choose('custom-block-prop-p1-kind', 'enum')

  let said = save()
  expect(said).toContain('aria-invalid="true"')
  expect(said).toMatch(new RegExp(`id="${fieldIdOf('label')}"[^>]*aria-describedby="${fieldIdOf('label')}-problem"`))
  expect(said).toMatch(new RegExp(`role="alert".{0,80}&quot;Ledger&quot; is already the name of another block type`))
  expect(lastFocused()).toBe(fieldIdOf('label'))

  said = write(fieldIdOf('label'), 'Till')
  expect(said).not.toContain('already the name of another block type')
  said = save()
  expect(said).toContain('Give the option a label.')
  expect(lastFocused()).toBe('custom-block-prop-p1-option-o1')

  said = write('custom-block-prop-p1-option-o1', 'Fast')
  said = press('Remove option 2')
  said = save()
  expect(said).toContain('A choice needs at least two options.')
  expect(control('button', 'custom-block-prop-p1-option-add')['aria-describedby']).toBe('custom-block-prop-p1-option-add-problem')
  expect(lastFocused()).toBe('custom-block-prop-p1-option-add')

  said = press('Add an option')
  said = save()
  expect(said).toContain('Give the option a label.')
  write('custom-block-prop-p1-option-o2', 'Slow')
  save()
  expect(drawing().blocks).toEqual([ledger, { type: 'till', label: 'Till', colour: '#4F6BED', category: 'Compute', extends: 'service', props: [{ key: 'speed', label: 'Speed', type: 'enum', options: [{ value: 'fast', label: 'Fast' }, { value: 'slow', label: 'Slow' }] }] }])
  expect(steps()).toBe(history + 1)
})

it('does not change the kind of a property that a block on the canvas holds a value for, and says why', () => {
  const withFee: PaletteEntry = { ...ledger, props: [{ key: 'fee', label: 'Fee', type: 'number', nullable: true }, { key: 'note', label: 'Note', type: 'text' }] }
  useDiagram.setState({ model: { ...model([node('l1', 'ledger', { fee: 3 }), node('x1', 'service')]), blocks: [withFee] } })
  panel.draw()

  press('Change Ledger')
  expect(control('select', 'custom-block-prop-p1-kind').disabled).toBe(true)
  expect(panel.draw()).toContain('A block on the canvas has a value for this property, so its kind cannot change.')
  // A property no block holds a value for can change.
  expect(control('select', 'custom-block-prop-p2-kind').disabled).toBe(false)
})

it('keeps an option a block on the canvas has chosen', () => {
  const paid: PaletteEntry = { ...ledger, props: [{ key: 'paidWith', label: 'Paid with', type: 'enum', options: [{ value: 'card', label: 'Card' }, { value: 'cash', label: 'Cash' }] }] }
  useDiagram.setState({ model: { ...model([node('l1', 'ledger', { paidWith: 'cash' })]), blocks: [paid] } })
  panel.draw()

  press('Change Ledger')
  expect(button('Remove option 1').disabled).toBe(false)
  expect(button('Remove option 2').disabled).toBe(true)
  expect(panel.draw()).toContain('A block on the canvas has this option chosen, so it cannot be removed.')
})

it('leaves the editor for the list with Escape, and the sheet stays open', () => {
  useDiagram.setState({ model: { ...model(), blocks: [ledger] } })
  panel.draw()
  press('Change Ledger')
  expect(lastFocused()).toBe(fieldIdOf('label'))

  expect(escapeForm()).toContain('aria-label="Change Ledger"')
  expect(sheetOpen()).toBe(true)
  expect(lastFocused()).toBe(changeIdOf('ledger'))

  press('Add a block type')
  escapeForm()
  expect(sheetOpen()).toBe(true)
  expect(lastFocused()).toBe(SHEET_IDS.add)

  // On the list, Escape closes the sheet as any sheet closes.
  escapeCard()
  expect(sheetOpen()).toBe(false)
})

it('asks before a half-written type is lost, wherever the leaving came from', () => {
  useDiagram.setState({ model: { ...model(), blocks: [ledger] } })
  panel.draw()
  const history = steps()
  press('Change Ledger')
  write(fieldIdOf('label'), 'Payment ledger')

  // Escape: asked, and nothing is lost. Escape on the card, where the focus is on Close, only goes on asking.
  expect(escapeForm()).toContain('This block type has changes that are not saved.')
  expect(lastFocused()).toBe(SHEET_IDS.keepEditing)
  expect(escapeCard()).toContain('This block type has changes that are not saved.')
  expect(sheetOpen()).toBe(true)
  // Escape on the question keeps editing.
  escapeQuestion()
  expect(valueOf(fieldIdOf('label'))).toBe('Payment ledger')
  expect(lastFocused()).toBe(fieldIdOf('label'))

  // Cancel: asked; keeping editing loses nothing; discarding returns to the list with nothing saved.
  press('Cancel')
  press('Keep editing')
  expect(valueOf(fieldIdOf('label'))).toBe('Payment ledger')
  press('Cancel')
  expect(press('Discard changes')).toContain('aria-label="Change Ledger"')
  expect(drawing().blocks).toEqual([ledger])
  expect(lastFocused()).toBe(changeIdOf('ledger'))

  // Close, and a press outside: asked; discarding closes the sheet with nothing saved.
  press('Change Ledger')
  write(fieldIdOf('label'), 'Payment ledger')
  press('Close')
  expect(sheetOpen()).toBe(true)
  press('Keep editing')
  pressOutside()
  expect(panel.draw()).toContain('This block type has changes that are not saved.')
  press('Discard changes')
  expect(sheetOpen()).toBe(false)
  expect(drawing().blocks).toEqual([ledger])
  expect(steps()).toBe(history)
})

it('cancels a type that was not changed without asking, and closes at once where nothing is half-written', () => {
  useDiagram.setState({ model: { ...model(), blocks: [ledger] } })
  panel.draw()
  press('Change Ledger')
  expect(press('Cancel')).toContain('aria-label="Change Ledger"')
  press('Change Ledger')
  expect(pressOutside()).toBe('')
  expect(sheetOpen()).toBe(false)
})

it.each([
  ['Leave them as plain blocks', [{ id: 'l1', type: 'database' }, { id: 'svc', type: 'service' }], 1],
  ['Take them away with it', [{ id: 'svc', type: 'service' }], 0],
] as const)('lets the person put the question away, then choose “%s”', (action, nodes, connections) => {
  useDiagram.setState({ model: {
    ...model([node('l1', 'ledger'), node('svc', 'service')], [edge('svc', 'l1')]),
    blocks: [ledger, archive],
  } })
  panel.draw()

  press('Remove Archive')
  expect(drawing().blocks).toEqual([ledger])
  expect(lastFocused()).toBe(SHEET_IDS.add)

  const asked = press('Remove Ledger')
  expect(asked).toContain('1 block on the canvas uses this type.')
  expect(asked).not.toContain('1 blocks')
  press('Keep the type')
  expect(drawing().blocks).toEqual([ledger])
  expect(lastFocused()).toBe(removeIdOf('ledger'))

  press('Remove Ledger')
  press(action)
  const after = drawing()
  expect(after.blocks).toBeUndefined()
  expect(after.nodes.map(({ id, type: kind }) => ({ id, type: kind }))).toEqual(nodes)
  expect(after.edges).toHaveLength(connections)
  expect(lastFocused()).toBe(SHEET_IDS.add)
})

it('offers no way to add a type at the limit, and says why', () => {
  useDiagram.setState({ model: { ...model(), blocks: Array.from({ length: 20 }, (_, at) => ({ ...ledger, type: `type${at}`, label: `Type ${at}` })) } })
  panel.draw()

  expect(button('Add a block type').disabled).toBe(true)
  expect(panel.draw()).toContain('This drawing has 20 block types, the most it can have. Remove one to add another.')
})

it('offers eight options at most', () => {
  expect(OPTIONS_MAX).toBe(8)
  useDiagram.setState({ model: { ...model(), blocks: [ledger] } })
  panel.draw()
  press('Change Ledger')
  press('Add a property')
  write('custom-block-prop-p1-label', 'Paid with')
  choose('custom-block-prop-p1-kind', 'enum')
  for (let at = 2; at < OPTIONS_MAX; at++) press('Add an option')
  expect(control('button', 'custom-block-prop-p1-option-add').disabled).toBe(true)
  expect(panel.draw()).toContain('A choice has eight options at most.')
})
