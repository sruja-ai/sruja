import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { PolicySheet } from './PolicySheet.tsx'
import { policyAsideKey } from './policyStanding.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots(), { ref: true }),
  useLayoutEffect: panelReactHooks(() => panel.slots(), { ref: true }).useEffect,
}))

const panel = panelTest(() => renderToStaticMarkup(<PolicySheet />))
const policy = {
  schemaVersion: 1, id: 'team-policy', name: 'Team policy', version: '1.0.0', maintainer: 'Team', description: 'Team checks',
  rules: [{ id: 'retry', severity: 'warn', appliesTo: ['queue'], question: 'Retry?', why: 'Recovery' }],
}

function change(id: string, target: { value?: string; files?: File[]; checked?: boolean }) {
  const input = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'input' && (props as { id: string }).id?.includes(id))
  if (!input) throw new Error(`Missing input ${id}`)
  const props = input[1] as { onChange: (event: { target: typeof target }) => void }
  props.onChange({ target })
  return panel.draw()
}

/** Escape pressed inside the dialog card: the card closes itself, as it does in the app. */
function escape() {
  panel.draw()
  const card = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'div' && (props as { role?: string }).role === 'dialog')
  if (!card) throw new Error('Missing dialog')
  const { onKeyDown } = card[1] as { onKeyDown: (event: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void }
  onKeyDown({ key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() })
}

/** The sheet closed, its form gone: what React does to the hooks when it unmounts, then a form opened anew. */
function reopen() {
  panel.dispose()
  panel.reset()
  useUi.setState({ checking: true })
  return panel.draw()
}

beforeEach(() => {
  panel.reset()
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, getElementById: () => null }))
  useUi.setState({ checking: true, checkedPolicies: [], importedPolicies: [], policyAside: {} })
  panel.draw()
})

afterEach(() => {
  panel.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('keeps a file decision through URL retries and moves only superseded outcomes into history', async () => {
  const heading = { focus: vi.fn(), scrollIntoView: vi.fn() }
  const find = vi.fn<() => typeof heading | null>(() => heading)
  Object.assign(document, { getElementById: find })
  const file = new File([JSON.stringify(policy)], 'team.json')
  change('policy-file', { files: [file] })
  await vi.waitFor(() => expect(panel.draw()).toContain('File: team.json — 1 check read.'))
  panel.click('View policy results')
  expect(heading.focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(heading.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
  find.mockReturnValueOnce(null)
  change('team-policy', { value: 'Deferred until migration' })
  expect(panel.click(/^Set aside/)).toContain('Deferred until migration')

  expect(find).toHaveBeenLastCalledWith(expect.stringMatching(/team-policy%22$/))
  heading.focus.mockClear()
  const request = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...policy, id: 'remote-policy', name: 'Remote policy' }))
    .mockResolvedValueOnce(new Response('', { status: 503 }))
  vi.stubGlobal('fetch', request)
  change('policy-url', { value: ' https://example.test/team.json ' })
  for (const outcome of ['Could not import policy.', 'Import complete.', 'Could not import policy.']) {
    panel.click('Fetch')
    await vi.waitFor(() => expect(panel.draw()).toContain(outcome))
    const [current = ''] = panel.draw().split('<details class="policy__said">')
    expect(current).toContain('File: team.json')
    expect(current.includes('HTTP 503')).toBe(outcome !== 'Import complete.')
    expect(panel.draw()).toContain('Deferred until migration')
  }
  expect(heading.focus).not.toHaveBeenCalled()
  expect(panel.draw()).toContain('Earlier attempts (2)')
  expect(useUi.getState().checkedPolicies).toEqual(['team-policy', 'remote-policy'])
  expect(panel.click(/^Restore/)).toContain('Question restored.')
})

it('guards a pending fetch while the button remains focusable', async () => {
  const request = vi.fn().mockResolvedValue(new Response('', { status: 503 }))
  vi.stubGlobal('fetch', request)
  change('policy-choose-', { checked: true })
  const selected = useUi.getState().checkedPolicies
  expect(selected).toHaveLength(1)
  change('policy-url', { value: 'https://example.test/team.json' })
  expect(panel.click('Fetch')).toContain('aria-disabled="true"')
  panel.click('Reading…')
  expect(request).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(panel.draw()).toContain('HTTP 503'))
  expect(useUi.getState().checkedPolicies).toEqual(selected)
  expect(change('policy-file', { files: [] })).toContain('HTTP 503')
  change('policy-file', { files: [new File(['{'], 'bad.json')] })
  await vi.waitFor(() => expect(panel.draw()).toContain('malformed JSON'))
  expect(panel.draw()).toContain('HTTP 503')
})

type Respond = (response: Response) => void
type Refuse = (reason: unknown) => void
/** How a read the test holds pending is made to settle, and with what. */
const late: [outcome: string, settle: (respond: Respond, refuse: Refuse) => void][] = [
  ['success', (respond) => respond(Response.json(policy))],
  ['rejection', (_respond, refuse) => refuse(new TypeError('Network error'))],
]
const dismissals = [
  ['Escape', escape],
  ['the Close button', () => panel.click('Close')],
] as const
/** Waits a turn, so that a read the test has just settled has run its course. */
const flushReads = () => new Promise<void>((done) => setTimeout(done, 0))

/** Starts a fetch that stays pending until the test settles it, and says which signal the form gave it. */
function startSlowFetch(address: string) {
  let respond!: Respond
  let refuse!: Refuse
  const request = vi.fn((_input: string, _options: { signal: AbortSignal }) => new Promise<Response>((resolve, reject) => { respond = resolve; refuse = reject }))
  vi.stubGlobal('fetch', request)
  change('policy-url', { value: address })
  expect(panel.click('Fetch')).toContain('Reading…')
  return { request, settle: (outcome: (respond: Respond, refuse: Refuse) => void) => outcome(respond, refuse), lifetime: request.mock.calls[0]![1].signal }
}

// A read still pending when the dialog is dismissed is not the reopened dialog's to report, and may not add or choose a
// policy either. The address it was fetching is not kept, and what the session had chosen and noted stands (#387).
it.each(dismissals.flatMap(([way, dismiss]) => late.map(([outcome, settle]) => ({ way, dismiss, outcome, settle }))))(
  'ends a pending read when $way dismisses the dialog, ignores its late $outcome, and leaves the dialog reopened clean',
  async ({ dismiss, settle }) => {
    change('policy-choose-reliability-basics', { checked: true })
    useUi.getState().setPolicyAside(policyAsideKey('reliability-basics', 'rel-no-backups'), 'Deferred until migration')
    const chosen = useUi.getState().checkedPolicies
    const slow = startSlowFetch('https://private.example/policy.json')
    expect(slow.lifetime.aborted).toBe(false)

    dismiss()
    expect(useUi.getState().checking).toBe(false)
    expect(panel.draw()).toBe('')
    panel.dispose()
    expect(slow.lifetime.aborted).toBe(true)
    slow.settle(settle)
    await flushReads()
    expect(useUi.getState().importedPolicies).toEqual([])
    expect(useUi.getState().checkedPolicies).toEqual(chosen)

    slow.request.mockImplementationOnce(() => Promise.resolve(Response.json(policy)))
    const reopened = reopen()
    expect(reopened).not.toMatch(/Import complete|Could not import|Reading…|Team policy|private\.example/)
    expect(reopened).toContain('Deferred until migration')
    change('policy-url', { value: 'https://example.test/policy.json' })
    panel.click('Fetch')
    await vi.waitFor(() => expect(panel.draw()).toContain('Import complete.'))
    expect(useUi.getState().checkedPolicies).toEqual([...chosen, policy.id])
    expect(useUi.getState().importedPolicies.map(({ source }) => source)).toEqual(['URL: https://example.test/policy.json'])
    expect(panel.draw()).toContain('Deferred until migration')
  },
)

it('keeps the newer decision when a read dismissed earlier succeeds after a retry', async () => {
  const slow = startSlowFetch('https://example.test/slow.json')
  escape()
  expect(panel.draw()).toBe('')
  panel.dispose()
  expect(slow.lifetime.aborted).toBe(true)

  slow.request.mockImplementationOnce(() => Promise.resolve(Response.json(policy)))
  reopen()
  change('policy-url', { value: 'https://example.test/team.json' })
  panel.click('Fetch')
  await vi.waitFor(() => expect(panel.draw()).toContain('Import complete.'))
  const afterRetry = useUi.getState()

  slow.settle((respond) => respond(Response.json({ ...policy, id: 'stale-policy', name: 'Stale policy' })))
  await flushReads()
  expect(useUi.getState()).toBe(afterRetry)
  expect(panel.draw()).toContain('Import complete.')
  expect(panel.draw()).not.toContain('Stale policy')
})

it.each(late)('ends a pending read when the editor opens, so that its late %s cannot replace what is written there', async (_outcome, settle) => {
  const written = { policy: { ...policy, name: 'Written here' } as never, source: 'Written in this session', content: 'written' }
  const slow = startSlowFetch('https://example.test/team.json')
  panel.click('New policy')
  expect(slow.lifetime.aborted).toBe(true)
  useUi.setState({ importedPolicies: [written], policyAside: { [policyAsideKey('team-policy', 'retry')]: 'Noted' } })
  const before = useUi.getState()
  slow.settle(settle)
  await flushReads()
  expect(useUi.getState()).toBe(before)
})

// A detail that only a pack that is switched off would show in Properties is called what that pack calls it, the pack is
// named, and it is switched on only when the person asks for it from the message (#699).
it('names a pack that is switched off, and switches it on only when asked from the message', async () => {
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([{ ...node('db1', 'database'), name: 'Patient DB' }]))
  const packsOf = () => useDiagram.getState().model.packs.map((pack) => pack.id)
  expect(packsOf()).toEqual(['core'])

  change('policy-choose-dpdp-basics', { checked: true })
  await vi.waitFor(() => expect(panel.draw()).toContain('Missing information for Patient DB (Retention (days)).'))
  const offered = panel.draw()
  expect(offered).toContain('These details can be entered once the pack that adds them to Properties is switched on.')
  expect(offered).toContain('Switch on Healthcare and DPDP compliance')
  expect(packsOf()).toEqual(['core'])

  panel.click('Switch on Healthcare and DPDP compliance')
  await vi.waitFor(() => expect(packsOf()).toEqual(['core', 'healthcare-india']))
  const switchedOn = panel.draw()
  expect(switchedOn).toContain('Healthcare and DPDP compliance switched on.')
  expect(switchedOn).toContain('Missing information for Patient DB (Retention (days)).')
  expect(switchedOn).not.toContain('Switch on')
})

// Where each check of a policy comes from is held to the file's rules at import: a file that breaks them is refused, and
// each problem is said on a line of its own, under the word that says the import did not happen.
it('draws each problem with the control of an imported file on a line of its own', async () => {
  const before = useUi.getState()
  change('policy-file', { files: [new File([JSON.stringify({ ...policy, rules: [{ ...policy.rules[0], control: { reviewBy: '2027-02-30', owner: 42 } }] })], 'wrong.json')] })
  await vi.waitFor(() => expect(panel.draw()).toContain('Could not import policy.'))

  const report = panel.draw().match(/<p class="policy__said policy__said--wrong">([\s\S]*?)<\/p>/)?.[1]
  expect(report).toContain('<strong>Could not import policy.</strong>')
  expect(report).toContain('File: wrong.json — rules[0].control.owner: must be text\nrules[0].control.reviewBy: must be a calendar date written YYYY-MM-DD')
  expect(useUi.getState().importedPolicies).toBe(before.importedPolicies)

  // A control's problems are said beside the file's others, not after they are put right.
  const { why: _left, ...unexplained } = policy.rules[0]!
  change('policy-file', { files: [new File([JSON.stringify({ ...policy, rules: [{ ...unexplained, control: { owner: 42 } }] })], 'both.json')] })
  await vi.waitFor(() => expect(panel.draw()).toContain('both.json'))
  expect(panel.draw()).toMatch(/both\.json — rules\[0\]\.why: [^\n]*\nrules\[0\]\.control\.owner: must be text/)
  const [sheet] = Object.values(import.meta.glob<string>('./inspector.css', { eager: true, query: '?raw', import: 'default' }))
  expect(sheet).toMatch(/\.policy__said\s*\{[^}]*white-space:\s*pre-line;/)
})
