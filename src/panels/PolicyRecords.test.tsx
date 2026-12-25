import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CheckRecord } from '../model/policyRecords.ts'
import { recordFingerprint } from '../rules/policyRecordStanding.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { ACCESS, RECOVERY, decision, evidence, ledgerModel, proposed, restrictedEvidence } from '../testing/policyRecords.ts'
import { CheckRecords, OtherPolicyRecords, SheetCheckRecords } from './PolicyRecords.tsx'
import { useRecordDrafts } from './policyRecordDraft.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
let ids = 0
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots()),
  useLayoutEffect: panelReactHooks(() => panel.slots()).useEffect,
  useId: () => panel.slots().slot(() => `id${ids++}`),
}))

const LEDGER = [{ targetId: 'ledger' }]
const access = () => <CheckRecords policy="access" check="readers" findings={LEDGER} />
let shown = access
const panel = panelTest(() => renderToStaticMarkup(shown()))
let focused = ''

/** The words on screen, without the markup. */
const words = (html: string) => html.replace(/<option[\s\S]*?<\/option>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
const records = () => (useDiagram.getState().model.policyRecords ?? []) as CheckRecord[]
const about = (target = 'ledger') => recordFingerprint(ledgerModel(), ACCESS.rules[0]!, target)!
const drawn = (tag: string, matches: (props: Record<string, unknown>) => boolean) => {
  const call = vi.mocked(jsxDEV).mock.calls.find(([drawnTag, props]) => drawnTag === tag && matches(props as Record<string, unknown>))
  if (!call) throw new Error(`Missing ${tag}`)
  return call[1] as Record<string, unknown> & { onChange: (event: object) => void; onSubmit: (event: object) => void; onKeyDown: (event: object) => void }
}
const write = (field: string, value: string) => {
  const tag = field === 'choice' ? 'select' : field === 'words' ? 'textarea' : 'input'
  drawn(tag, ({ id }) => String(id).endsWith(`-${field}`)).onChange({ target: { value } })
  panel.draw()
}
const submit = () => {
  drawn('form', () => true).onSubmit({ preventDefault: () => undefined })
  return words(panel.draw())
}
const buttonId = (name: string | RegExp) => (panel.button(name) as unknown as { id: string }).id

async function open(policyRecords?: unknown) {
  await useDiagram.getState().open({ ...ledgerModel(), ...(policyRecords !== undefined && { policyRecords }) })
}

beforeEach(async () => {
  panel.reset()
  focused = ''
  shown = access
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12) })
  // An element is on screen while the last draw has its id.
  const page = {
    activeElement: null as object | null,
    getElementById: (id: string) => {
      if (!vi.mocked(jsxDEV).mock.calls.some(([, props]) => (props as { id?: string }).id === id)) return null
      const element = { focus: () => { focused = id; page.activeElement = element } }
      return element
    },
  }
  vi.stubGlobal('document', page)
  useDiagram.setState(createInitialState(), true)
  useRecordDrafts.setState({ drafts: {} })
  useUi.setState({ viewOnly: false, presenting: null, author: '' })
  await open()
})

afterEach(() => {
  panel.dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const openRecords = () => {
  panel.draw()
  return words(panel.click(/^Evidence and decisions/))
}

/** Opens the form for evidence, fills it in and saves it. */
function giveEvidence(says = 'supports', text = 'The access list.') {
  panel.click('Add evidence about ledger')
  write('choice', says)
  write('words', text)
  write('who', 'Asha')
  return submit()
}
function decide(choice = 'accepted', reason = 'Two people can read it.', until?: string) {
  panel.click('Record a decision about ledger')
  write('choice', choice)
  write('words', reason)
  if (until !== undefined) write('until', until)
  if (useUi.getState().author === '') write('who', 'Ravi')
  return submit()
}

describe('the records of a policy question', () => {
  it('adds evidence and records a decision as two actions, each one undo step', () => {
    expect(words(panel.draw())).toContain('Evidence and decisions: no evidence')
    openRecords()
    expect(giveEvidence()).toMatch(/decisions: evidence given .*Evidence by Asha on .*: supports\. The access list\./)
    expect(decide()).toMatch(/decisions: decided Its evidence: evidence given\. Decision by Asha on .*: accepted\. Two people can read it\./)
    expect(records().map((one) => one.kind)).toEqual(['evidence', 'decision'])

    const { undo, redo } = useDiagram.getState()
    undo()
    expect(records().map((one) => one.kind)).toEqual(['evidence'])
    undo()
    expect(useDiagram.getState().model).not.toHaveProperty('policyRecords')
    expect(words(panel.draw())).not.toContain('Decision recorded.')
    redo()
    redo()
    expect(records().map((one) => one.kind)).toEqual(['evidence', 'decision'])
  })

  it('keeps the records of two policies about one block apart', () => {
    openRecords()
    giveEvidence()
    decide()
    expect(records().every((one) => one.policy === 'access')).toBe(true)

    panel.reset()
    shown = () => <CheckRecords policy="recovery" check="readers" findings={LEDGER} />
    expect(words(panel.draw())).toContain('Evidence and decisions: no evidence')
    expect(openRecords()).not.toMatch(/Asha|Two people/)
  })

  it('uses the name the comments were last written under, and remembers the one written here', () => {
    useUi.setState({ author: 'Meera' })
    openRecords()
    panel.click('Add evidence about ledger')
    expect(drawn('input', ({ id }) => String(id).endsWith('-who')).value).toBe('Meera')
    write('choice', 'supports')
    write('words', 'List')
    write('who', 'Asha')
    submit()
    expect(useUi.getState().author).toBe('Asha')
  })

  it('reopens a decision after a property changed, and says what changed', () => {
    openRecords()
    decide()
    useDiagram.getState().updateBlock('ledger', { props: { backups: false } })
    const said = words(panel.draw())

    expect(said).toContain('Evidence and decisions: reopened')
    expect(said).toContain('What was decided about has changed since the decision')
    expect(said).toContain('Changed since: properties.')
    useDiagram.getState().undo()
    expect(words(panel.draw())).toContain('Evidence and decisions: decided')
  })

  it('does not show an earlier decision as in force when a later one may not read, and says how many do not', async () => {
    await open([decision({ about: about() }), { kind: 'decision', policy: 'access', check: 'readers', target: 'ledger', at: '2026-12-02' }])
    const said = openRecords()

    expect(said).toContain('Evidence and decisions: decision unclear')
    expect(said).toContain('A later decision may be in a record that could not be read')
    expect(said).toContain('Records about it that could not be read: 1.')
    expect(said.indexOf('Decisions not in force: 1')).toBeLessThan(said.indexOf('Decision by Asha'))
    expect(said.indexOf('Decisions not in force: 1')).toBeGreaterThan(-1)
  })

  it('says why evidence is out of date or conflicting, and when an exception has expired', async () => {
    await open([evidence({ about: about(), goodUntil: '2026-12-23' })])
    expect(openRecords()).toMatch(/out of date None of the evidence is current.*Good until 2026-12-23\. Its date has gone by\./)
    await open([evidence({ about: about() }), evidence({ id: 'r2', says: 'contradicts', about: about() })])
    expect(words(panel.draw())).toContain('conflicting Current evidence says different things.')
    await open([decision({ about: about(), decision: 'exception', until: '2026-12-23' })])
    expect(words(panel.draw())).toMatch(/exception expired .*The date of the exception has gone by\..*exception until 2026-12-23\./)
  })

  it('asks for a reason and a date that is still to come of an exception, at the field', () => {
    openRecords()
    panel.click('Record a decision about ledger')
    write('choice', 'exception')
    write('who', 'Ravi')
    expect(submit()).toMatch(/Write the reason\..*Choose the last date the exception holds\./)
    write('words', 'The old readers go in January.')
    expect(words(panel.draw())).not.toContain('Write the reason.')
    expect(words(panel.draw())).toContain('Choose the last date the exception holds.')
    expect(focused).toMatch(/-words$/)
    expect(records()).toEqual([])
    write('words', 'The old readers go in January.')
    write('until', '2027-01-31')
    expect(submit()).toContain('exception until 2027-01-31.')
  })

  it('shows of restricted evidence whom to ask and nothing else', async () => {
    await open([restrictedEvidence({ about: about(), says: 'contradicts', goodUntil: '2027-03-31' })])
    const said = openRecords()
    expect(said).toContain('Restricted evidence. Ask: Security team, room 4')
    expect(said).not.toMatch(/contradicts|2027-03-31|Asha/)
  })

  it('opens a link in a new tab without a way back to this page', async () => {
    await open([evidence({ about: about(), link: 'https://wiki.example.com/a?b=1' })])
    panel.draw()
    expect(panel.click(/^Evidence and decisions/)).toContain('<a href="https://wiki.example.com/a?b=1" target="_blank" rel="noopener noreferrer">')
  })

  it('takes a proposal of an agent as evidence of the person who accepts it, and leaves the proposal until it is removed', async () => {
    const proposal = proposed({ about: about() })
    await open([proposal])
    expect(openRecords()).toMatch(/proposed only .*Proposed by the agent review-agent on .*, which read sha256:0a1b: supports\./)
    panel.click('Accept as my evidence about ledger')
    write('who', 'Asha')
    submit()

    expect(records()[0]).toEqual(proposal)
    expect(records()[1]).toMatchObject({ by: 'Asha', says: 'supports', words: 'The access list of November.' })
    expect(focused).toBe(buttonId('Accept as my evidence about ledger'))
    expect(words(panel.click('Remove the evidence by review-agent'))).toContain('Evidence removed. Undo')
    expect(records()).toHaveLength(1)
  })

  it('removes one record, focuses the way to undo it, and puts it back where it was', async () => {
    const kept = [decision({ about: about() }), evidence({ about: about() }), 'text']
    await open(kept)
    openRecords()
    panel.click('Remove the decision by Asha')
    expect(records()).toEqual(kept.slice(1))
    expect(focused).toBe(buttonId('Undo'))
    expect(words(panel.click('Undo'))).toContain('Removal undone.')
    expect(useDiagram.getState().model.policyRecords).toEqual(kept)
    expect(focused).toBe(buttonId('Remove the decision by Asha'))
  })

  it('says that an earlier decision is in force again when the one that replaced it is removed', async () => {
    await open([decision({ about: about(), by: 'Ravi' }), decision({ about: about(), id: 'd2', at: '2026-12-02T09:00:00Z', decision: 'change needed' })])
    openRecords()
    expect(words(panel.click('Remove the decision by Asha'))).toContain('Decision removed. An earlier one is in force again: accepted, by Ravi. Undo')
  })

  it('offers no undo of a removal once the records have changed otherwise', async () => {
    await open([evidence({ about: about() })])
    openRecords()
    panel.click('Remove the evidence by Asha')
    useDiagram.getState().undo()
    expect(words(panel.draw())).not.toMatch(/Evidence removed|Undo/)
  })

  it('offers no action while the diagram is only shown, and still shows the records', async () => {
    await open([evidence({ about: about() }), proposed({ id: 'p1', about: about() })])
    openRecords()
    panel.click('Add evidence about ledger')
    useUi.setState({ viewOnly: true })
    const html = panel.draw()
    expect(words(html)).toMatch(/Evidence by Asha.*This diagram is view-only/)
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(html).not.toContain('<form')
  })

  it('offers no action where the records are not a list, and leaves them', async () => {
    await open({ note: 'mine' })
    const said = openRecords()
    expect(said).toContain('could not be read, so nothing can be added')
    expect(said).not.toContain('Add evidence')
    expect(useDiagram.getState().model.policyRecords).toEqual({ note: 'mine' })
  })

  it('focuses the first field of a form it opens, and the button again after Escape, which keeps the words', () => {
    openRecords()
    panel.click('Record a decision about ledger')
    const id = buttonId('Record a decision about ledger')
    expect(focused).toBe(`${id}-choice`)
    write('words', 'Half a reason')
    const key = { key: 'Escape', nativeEvent: { isComposing: false }, preventDefault: vi.fn(), stopPropagation: vi.fn() }
    drawn('form', () => true).onKeyDown(key)
    expect(panel.draw()).not.toContain('<form')
    expect(key.stopPropagation).toHaveBeenCalled()
    expect(focused).toBe(id)
    expect(panel.click('Record a decision about ledger')).toContain('Half a reason')
    panel.click('Cancel')
    expect(focused).toBe(id)
    expect(panel.click('Record a decision about ledger')).not.toContain('Half a reason')
  })

  it('counts how several blocks stand, and opens each by name', async () => {
    shown = () => <CheckRecords policy="access" check="readers" findings={[...LEDGER, { targetId: 'archive' }]} />
    await open([evidence({ about: about() })])
    expect(words(panel.draw())).toContain('Evidence and decisions: 1 evidence given, 1 no evidence')
    expect(openRecords()).toMatch(/ledger: evidence given .*archive: no evidence/)
    expect(words(panel.click(/^archive/))).not.toContain('Asha')
  })
})

describe('the records no question shows', () => {
  beforeEach(() => {
    shown = () => <OtherPolicyRecords />
  })

  it('has a check that asks nothing now, a record whose target is gone, and how many do not read', async () => {
    const quietRule = { ...ACCESS.rules[0]!, when: { prop: 'backups', eq: false } }
    const quiet = { ...ACCESS, rules: [quietRule] }
    await useDiagram.getState().open({ ...ledgerModel(), policies: [quiet, RECOVERY], policyRecords: [decision(), decision({ id: 'd2', target: 'gone' }), evidence({ id: 'r9', policy: 'recovery' }), 'text'] })
    const said = words(panel.draw())

    expect(said).toMatch(/Checks that ask nothing now: access · Who can read this ledger\? · ledger: reopened/)
    expect(said).toMatch(/access · Who can read this ledger\? · gone \(removed\) Decision by Asha/)
    expect(said).toContain('Records that could not be read. They are kept and not used: 1')
    expect(said).not.toContain('recovery')
  })

  it('is empty where every record is on a card, and stays to undo the removal of the last', async () => {
    await open([evidence()])
    expect(words(panel.draw()).trim()).toBe('')
    await open([evidence({ target: 'gone' })])
    panel.draw()
    expect(words(panel.click('Remove the evidence by Asha'))).toContain('Evidence removed. Undo')
    panel.click('Undo')
    expect(records()).toHaveLength(1)
  })
})

describe('the records in the policy sheet', () => {
  it('are about the check the diagram has, and not about another version or a policy it does not have', () => {
    const sheet = (policy: typeof ACCESS) => words(renderToStaticMarkup(<SheetCheckRecords policy={policy} check="readers" findings={LEDGER} />))
    panel.draw()
    expect(sheet({ ...ACCESS, version: '2.0.0' })).toContain('Evidence and decisions: no evidence')
    expect(sheet({ ...ACCESS, rules: [{ ...ACCESS.rules[0]!, question: 'Who else?' }] })).toContain('The diagram has another version of this check.')
    expect(sheet({ ...ACCESS, id: 'other' })).toBe('')
  })
})
