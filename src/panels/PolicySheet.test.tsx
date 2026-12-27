import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelEdge, ModelNode } from '../model/types.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { MAX_RESOURCE_FILE_BYTES } from '../io/fileSize.ts'
import { PolicySheet } from './PolicySheet.tsx'
import { importPolicy, standard } from './policyImport.ts'
import { policyAsideKey } from './policyStanding.ts'

const policy = {
  schemaVersion: 1,
  id: 'team-storage',
  name: 'Team storage',
  version: '1.2.0',
  maintainer: 'Data team',
  description: 'Design questions about stores.',
  rules: [{ id: 'owner', severity: 'warn', appliesTo: ['database'], question: 'Who owns this store?', why: 'Every store needs an owner.' }],
}
const file = (data: unknown, name = 'team.json') => new File([JSON.stringify(data)], name)
const url = 'https://example.test/policy.json'
/** The lifetime of a dialog nobody dismisses: the reads below are all allowed to finish. */
const openDialog = new AbortController().signal

/**
 * The sheet that checks a drawing against a policy (spec 04): the standard policies to choose
 * from, a policy imported from a file or an address, and where each of its checks stands on the
 * drawing — said as advice, never as a grade or a score out of a total.
 */

describe('the sheet that checks a drawing against a policy', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [], checking: true, checkedPolicies: [], importedPolicies: [], policyAside: {} })
  })
  afterEach(() => vi.unstubAllGlobals())

  /** The sheet for a drawing checked against Reliability basics: the drawing is opened as the app opens it, then the page is drawn once. */
  const drawn = async (nodes: ModelNode[], edges: ModelEdge[] = []): Promise<string> => {
    useUi.setState({ checkedPolicies: ['reliability-basics'] })
    useDiagram.setState({ model: model(nodes, edges) })
    await useDiagram.getState().open(useDiagram.getState().model)
    return renderToStaticMarkup(<PolicySheet />)
  }

  it('is not on show until it is asked for', () => {
    useUi.setState({ checking: false })

    expect(renderToStaticMarkup(<PolicySheet />)).toBe('')
  })

  it('lists the standard policies, with who stands behind each and how many checks it holds', () => {
    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('DPDP basics')
    expect(said).toContain('Reliability basics')
    expect(said).toContain('sruja')
    expect(said).toContain('5 checks')
    expect(said).toContain('6 checks')
  })

  it('offers a policy to import from a file, and one to fetch from an address', () => {
    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('Import a policy file')
    expect(said).toContain('policy-url')
  })

  it('says a policy is advice, and that an imported one is nobody\u2019s word but its own', () => {
    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('not legal advice')
    expect(said).toContain('not checked by anyone here')
    expect(said).toContain('do not block CI')
    expect(said).toContain('only pack invariants do')
    expect(said).toContain('stay in this session until you add them to this diagram’s review')
    expect(said).toContain('separate from Owner in About')
  })

  it('summarizes policy results with advisory wording', async () => {
    const said = await drawn([node('svc1', 'service', { instances: 1 }), node('db1', 'database', { replicas: 1 })], [edge('svc1', 'db1', { interaction: 'read-write' })])

    expect(said).toContain('offer advice')
    expect(said).toContain('Questions raised (4) · No matching blocks or connections (2)')
    expect(said).not.toMatch(/\d+ of (its )?\d+ checks/)
  })

  it('offers a results shortcut when a policy is active and renders the results after setup', async () => {
    const unopened = renderToStaticMarkup(<PolicySheet />)
    expect(unopened).toMatch(/<button[^>]*disabled[^>]*>View policy results<\/button>/)
    expect(unopened).not.toContain('>Policy results</h3>')

    const said = await drawn([])
    expect(said).toMatch(/<button[^>]*class="button policy__view-results">View policy results<\/button>/)
    expect(said).toMatch(/Import a policy file[\s\S]*<h3[^>]*tabindex="0">Policy results<\/h3>[\s\S]*>Reliability basics<\/h4>/)
  })

  it('lists checks without matching targets', async () => {
    const said = await drawn([node('db1', 'database')])

    expect(said).toContain('No matching blocks or connections (4)')
    expect(said).toContain('No match for queue.')
    expect(said.match(/No matching blocks or connections/g)).toHaveLength(1)
    expect(said).toContain('Where does a message go that keeps failing?')
  })

  it('counts and explains disabled checks separately from checks without a match', async () => {
    await useDiagram.getState().open(model([node('db1', 'database')]))
    await importPolicy(file({
      ...policy,
      rules: [
        { ...policy.rules[0], defaultOff: true },
        { ...policy.rules[0], id: 'queue-owner', appliesTo: ['queue'], question: 'Who owns this queue?' },
      ],
    }), openDialog)

    const said = renderToStaticMarkup(<PolicySheet />)
    expect(said).toContain('No matching blocks or connections (1) · Disabled checks (1)')
    expect(said).toContain('Who owns this store?</strong> This optional check is turned off for this drawing.')
    expect(said).toContain('Who owns this queue?</strong> No match for queue.')
  })

  it('asks about the database alone with a queue drawn beside it, and about the queue alone', async () => {
    const said = await drawn([node('db1', 'database'), node('q1', 'queue')])

    expect(said).toContain('If this store is lost or corrupted, what is restored from?</strong> — db1')
    expect(said).toContain('Where does a message go that keeps failing?</strong> — q1')
  })

  it('names the affected block and property on a raised question, as Properties names the property', async () => {
    const missing = await drawn([{ ...node('q1', 'queue'), name: 'Orders queue' }, node('q2', 'queue', { deadLetter: false })])
    expect(missing).toContain('Questions raised (1)')
    expect(missing).toContain('Missing information for Orders queue (Dead-letter queue).')
    expect(missing).not.toContain('(deadLetter)')

    const explicit = await drawn([node('q1', 'queue', { deadLetter: false })])
    expect(explicit).toContain('Questions raised (1)')
    expect(explicit).not.toContain('Missing information for')

    const noQuestion = await drawn([node('q1', 'queue', { deadLetter: true })])
    expect(noQuestion).toContain('No question raised (1)')
    expect(noQuestion).not.toContain('Where does a message go that keeps failing?')
  })

  it('names the affected connection and property when a check is silent', async () => {
    const source = { ...node('api', 'service'), name: 'Orders API' }
    const destination = { ...node('db', 'database'), name: 'Orders store' }
    await useDiagram.getState().open(model([source, destination], [{ ...edge('api', 'db'), label: 'Writes' }]))
    await importPolicy(file({
      ...policy,
      rules: [{ ...policy.rules[0], appliesTo: ['edge'], when: { prop: 'owner', eq: 'ops' } }],
    }), openDialog)

    const said = renderToStaticMarkup(<PolicySheet />)
    expect(said).toContain('Missing information (1)')
    expect(said).toContain('Missing information for Writes (Orders API → Orders store) (owner).')
  })

  it('counts a check put to one side apart from where the drawing would put it', async () => {
    useUi.setState({ policyAside: {
      [policyAsideKey('reliability-basics', 'rel-no-backups')]: 'Backups are taken by the platform',
      [policyAsideKey('reliability-basics', 'rel-no-dead-letter')]: 'No queue here',
    } })

    const said = await drawn([node('db1', 'database', { replicas: 2 })])

    expect(said).toContain('No question raised (1) · No matching blocks or connections (3) · Set aside (2)')
    expect(said).toContain('If this store is lost or corrupted')
    expect(said).toContain('Backups are taken by the platform')
  })

  it('names set-aside and restore controls by question and scopes the notes to policy checks', async () => {
    await importPolicy(file(policy), openDialog)
    const active = renderToStaticMarkup(<PolicySheet />)

    expect(active).toContain('Set-aside notes apply only to policy checks.')
    expect(active).toContain('aria-label="Reason for setting aside &quot;Who owns this store?&quot;"')
    expect(active).toContain('aria-label="Set aside &quot;Who owns this store?&quot;"')
    expect(active).toContain('<p class="policy__confirmation" role="status"></p>')

    useUi.getState().setPolicyAside(policyAsideKey(policy.id, 'owner'), 'Operations owns it')
    const setAside = renderToStaticMarkup(<PolicySheet />)
    expect(setAside).toContain('aria-label="Restore &quot;Who owns this store?&quot;"')

    const reasonId = active.match(/<input id="([^"]+)"[^>]*aria-label="Reason for setting aside &quot;Who owns this store\?/)?.[1]
    expect(reasonId).toBeTruthy()
    expect(setAside).toContain(`<button id="${reasonId}" type="button" class="link-button"`)
  })

  it('reuses identical file and URL imports and keeps the first source and set-aside reason', async () => {
    const { version, ...rest } = policy
    const fetchPolicy = vi.fn(async () => Response.json({ ...rest, version }))
    vi.stubGlobal('fetch', fetchPolicy)

    expect(await importPolicy(file(policy), openDialog)).toMatchObject({ ok: true, said: expect.stringContaining('1 check read') })
    useUi.getState().setPolicyAside(policyAsideKey(policy.id, 'owner'), 'Owned by operations')
    for (const source of [file(policy), url, url]) {
      expect(await importPolicy(source, openDialog)).toMatchObject({ ok: true, said: expect.stringContaining('already imported') })
    }

    expect(fetchPolicy).toHaveBeenCalledWith(url, { signal: openDialog })
    expect(useUi.getState().checkedPolicies).toEqual([policy.id])
    expect(useUi.getState().importedPolicies).toHaveLength(1)
    const said = renderToStaticMarkup(<PolicySheet />)
    expect(said).toContain('v1.2.0 · File: team.json')
    expect(said).toContain('Owned by operations')
  })

  it.each([
    ['fetch rejection', () => Promise.reject(new TypeError('Network error')), 'could not be fetched. Check the address and your connection, then try again.'],
    ['HTTP 503', async () => new Response('<html>Unavailable</html>', { status: 503 }), 'returned HTTP 503. Try again later or use another address.'],
    ['response read rejection', async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) { controller.error(new Error('Interrupted download')) },
    })), '— The response could not be read. Try fetching it again.'],
    ['malformed JSON', async () => new Response('{'), 'contains malformed JSON. Check that the address serves valid JSON, then try again.'],
  ] as const)('preserves the session and allows retry after %s during URL import', async (_reason, firstFetch, message) => {
    await importPolicy(file(policy), openDialog)
    useUi.getState().setPolicyAside(policyAsideKey(policy.id, 'owner'), 'Existing exception')
    const before = useUi.getState()
    const retryPolicy = { ...policy, id: 'retry-storage' }
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(firstFetch).mockResolvedValueOnce(Response.json(retryPolicy)))

    expect(await importPolicy(url, openDialog)).toEqual({ ok: false, said: `URL: ${url} ${message}` })
    expect(useUi.getState()).toBe(before)

    expect(await importPolicy(url, openDialog)).toMatchObject({ ok: true, said: expect.stringContaining('1 check read') })
    expect(useUi.getState().importedPolicies.map(({ policy }) => policy.id)).toEqual([policy.id, retryPolicy.id])
    expect(useUi.getState().checkedPolicies).toEqual([policy.id, retryPolicy.id])
    expect(renderToStaticMarkup(<PolicySheet />)).toContain('Existing exception')
  })

  it.each([
    ['unreadable schema version', () => new File(['{"schemaVersion":{"toString":null}}'], 'team.json'), '— schemaVersion: is not a number, and this app reads 1'],
    ['file read rejection', () => {
      const unreadable = file(policy)
      vi.spyOn(unreadable, 'text').mockRejectedValueOnce(new Error('File unavailable'))
      return unreadable
    }, 'could not be read. Select the file again or choose another copy.'],
    ['malformed JSON', () => new File(['{'], 'team.json'), 'contains malformed JSON. Fix the JSON and select the file again.'],
  ] as const)('preserves the session and allows retry after %s during file import', async (_reason, firstFile, message) => {
    await importPolicy(file(policy), openDialog)
    const before = useUi.getState()
    const retryPolicy = { ...policy, id: 'retry-storage' }

    expect(await importPolicy(firstFile(), openDialog)).toEqual({ ok: false, said: expect.stringContaining(`File: team.json ${message}`) })
    expect(useUi.getState()).toBe(before)

    expect(await importPolicy(file(retryPolicy), openDialog)).toMatchObject({ ok: true, said: expect.stringContaining('1 check read') })
    expect(useUi.getState().importedPolicies.map(({ policy }) => policy.id)).toEqual([policy.id, retryPolicy.id])
    expect(useUi.getState().checkedPolicies).toEqual([policy.id, retryPolicy.id])
  })

  it('names what a structured policy lacks, and lets the session stand for the retry', async () => {
    await importPolicy(file(policy), openDialog)
    const before = useUi.getState()

    expect(await importPolicy(new File(['{}'], 'team.json'), openDialog)).toEqual({
      ok: false,
      said: expect.stringContaining('File: team.json — schemaVersion: is undefined, and this app reads 1'),
    })
    expect(useUi.getState()).toBe(before)
  })

  it('replaces a session policy, keeping reasons only for unchanged checks', async () => {
    vi.stubGlobal('fetch', async () => Response.json(policy))
    await importPolicy(url, openDialog)
    const key = policyAsideKey(policy.id, 'owner')
    useUi.getState().setPolicyAside(key, 'Existing exception')
    useUi.getState().choosePolicy(policy.id, false)
    const changed = { ...policy, version: '2.0.0' }
    expect(await importPolicy(file(changed), openDialog)).toMatchObject({ ok: true })
    expect(useUi.getState().policyAside[key]).toBe('Existing exception')
    expect(useUi.getState().checkedPolicies).toEqual([policy.id])

    const revised = { ...changed, rules: [{ ...policy.rules[0], question: 'Who maintains it?' }] }
    expect(await importPolicy(file(revised), openDialog)).toMatchObject({ ok: true })
    expect(useUi.getState().policyAside[key]).toBeUndefined()
    expect(useUi.getState().importedPolicies.map((entry) => entry.policy)).toEqual([revised])
    expect(renderToStaticMarkup(<PolicySheet />)).toContain('v2.0.0 · File: team.json')
  })

  it('reserves built-in policy IDs even for identical content fetched by URL', async () => {
    const bundled = standard.offered[0]!.policy
    vi.stubGlobal('fetch', async () => Response.json(bundled))
    const before = useUi.getState()

    for (const source of [url, file({ ...bundled, version: '2.0.0' })]) {
      expect(await importPolicy(source, openDialog)).toMatchObject({ ok: false, said: expect.stringContaining('Choose the built-in policy') })
      expect(useUi.getState()).toBe(before)
    }
  })

  it('uses the latest selections and imports when a URL completes after a file', async () => {
    let respond!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => { respond = resolve })
    vi.stubGlobal('fetch', () => pending)
    useUi.getState().choosePolicy('dpdp-basics', true)
    const loading = importPolicy(url, openDialog)
    await importPolicy(file(policy), openDialog)
    useUi.getState().choosePolicy('dpdp-basics', false)
    useUi.getState().choosePolicy('reliability-basics', true)
    respond(Response.json({ ...policy, id: 'remote-storage' }))

    expect(await loading).toMatchObject({ ok: true })
    expect(useUi.getState().checkedPolicies).toEqual([policy.id, 'reliability-basics', 'remote-storage'])
    expect(useUi.getState().importedPolicies.map(({ policy }) => policy.id)).toEqual(['team-storage', 'remote-storage'])
  })

  it.each([policy.version, '2.0.0'])('checks a late URL response for the same ID at v%s', async (version) => {
    let respond!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => { respond = resolve })
    vi.stubGlobal('fetch', () => pending)
    const loading = importPolicy(url, openDialog)
    await importPolicy(file(policy), openDialog)
    const before = useUi.getState()
    respond(Response.json({ ...policy, version }))

    expect(await loading).toMatchObject({ ok: true })
    if (version === policy.version) expect(useUi.getState()).toBe(before)
    expect(useUi.getState().importedPolicies.map((entry) => entry.policy.version)).toEqual([version])
  })

  // A dialog dismissed while a read is pending takes the read with it (#387): one that settles afterwards, however it
  // settles, must not add or choose a policy, since no form is left to say so.
  it.each([
    ['a late success', (respond: (response: Response) => void) => respond(Response.json(policy))],
    ['a late rejection', (_respond: (response: Response) => void, reject: (reason: unknown) => void) => reject(new TypeError('Network error'))],
  ] as const)('says nothing and changes nothing when the dialog is dismissed before a URL read settles with %s', async (_outcome, settle) => {
    let respond!: (response: Response) => void
    let reject!: (reason: unknown) => void
    const fetchPolicy = vi.fn(() => new Promise<Response>((resolve, refuse) => { respond = resolve; reject = refuse }))
    vi.stubGlobal('fetch', fetchPolicy)
    useUi.getState().choosePolicy('reliability-basics', true)
    useUi.getState().setPolicyAside(policyAsideKey('reliability-basics', 'rel-no-backups'), 'Taken by the platform')
    const before = useUi.getState()
    const dialog = new AbortController()

    const loading = importPolicy(url, dialog.signal)
    expect(fetchPolicy).toHaveBeenCalledWith(url, { signal: dialog.signal })
    dialog.abort()
    settle(respond, reject)
    expect(await loading).toBeNull()
    expect(useUi.getState()).toBe(before)
    const said = renderToStaticMarkup(<PolicySheet />)
    expect(said).toContain('Taken by the platform')
    expect(said).not.toContain(policy.name)
  })

  it('says nothing when the browser stops the request of a dismissed dialog', async () => {
    vi.stubGlobal('fetch', vi.fn((_input: string, { signal }: { signal: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('The dialog was dismissed', 'AbortError')))
    })))
    const before = useUi.getState()
    const dialog = new AbortController()

    const loading = importPolicy(url, dialog.signal)
    dialog.abort()
    expect(await loading).toBeNull()
    expect(useUi.getState()).toBe(before)
  })

  it('says nothing when the body of a dismissed dialog\u2019s URL read cannot be read', async () => {
    let respond!: () => void
    let read!: () => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => {
      respond = () => {
        const stream = new ReadableStream<Uint8Array>({
          pull() {
            return new Promise<void>((_done, reject) => {
              read = () => reject(new TypeError('The response could not be read'))
            })
          },
        })
        resolve(new Response(stream))
      }
    })))
    const before = useUi.getState()
    const dialog = new AbortController()

    const loading = importPolicy(url, dialog.signal)
    respond()
    await new Promise<void>((done) => setTimeout(done, 0))
    dialog.abort()
    read()
    expect(await loading).toBeNull()
    expect(useUi.getState()).toBe(before)
  })

  it('changes nothing when the dialog is dismissed before a file read settles', async () => {
    let read!: (text: string) => void
    const unreadable = file(policy)
    vi.spyOn(unreadable, 'text').mockImplementationOnce(() => new Promise<string>((resolve) => { read = resolve }))
    const before = useUi.getState()
    const dialog = new AbortController()

    const loading = importPolicy(unreadable, dialog.signal)
    dialog.abort()
    read(JSON.stringify(policy))
    expect(await loading).toBeNull()
    expect(useUi.getState()).toBe(before)
  })

  it('keeps a policy admitted before the dialog was dismissed', async () => {
    vi.stubGlobal('fetch', async () => Response.json(policy))
    const dialog = new AbortController()

    expect(await importPolicy(url, dialog.signal)).toMatchObject({ ok: true })
    dialog.abort()
    expect(useUi.getState().importedPolicies.map(({ policy }) => policy.id)).toEqual([policy.id])
    expect(useUi.getState().checkedPolicies).toEqual([policy.id])
  })

  it('does not share a set-aside reason across different policy and check IDs', async () => {
    await importPolicy(file({ ...policy, id: 'a:b', rules: [{ ...policy.rules[0], id: 'c' }] }), openDialog)
    await importPolicy(file({ ...policy, id: 'a', rules: [{ ...policy.rules[0], id: 'b:c', question: 'Who restores this store?' }] }), openDialog)
    useUi.getState().setPolicyAside(policyAsideKey('a:b', 'c'), 'First policy only')

    const said = renderToStaticMarkup(<PolicySheet />)
    expect(said).toContain('First policy only')
    expect(said).toContain('Who restores this store?')
  })

  it('refuses a file and an address whose control is written wrong, with one line for each problem, and lets the session stand', async () => {
    await importPolicy(file(policy), openDialog)
    const before = useUi.getState()
    const control = { source: 'Internal access standard', reviewBy: '2027-02-30', owner: 'x'.repeat(501) }
    const lines = 'rules[0].control.owner: must be at most 500 characters\nrules[0].control.reviewBy: must be a calendar date written YYYY-MM-DD'
    vi.stubGlobal('fetch', async () => Response.json({ ...policy, rules: [{ ...policy.rules[0], control }] }))

    expect(await importPolicy(file({ ...policy, id: 'written-wrong', rules: [{ ...policy.rules[0], control }] }), openDialog)).toEqual({ ok: false, said: `File: team.json — ${lines}` })
    expect(await importPolicy(url, openDialog)).toEqual({ ok: false, said: `URL: ${url} — ${lines}` })
    expect(useUi.getState()).toBe(before)
    expect(useUi.getState().importedPolicies.map(({ policy: { id } }) => id)).toEqual([policy.id])
  })

  it('shows where each check comes from, whom it belongs to and what to ask to see, as text, where the policy says', async () => {
    const control = { source: 'https://example.test/access-standard <b>4</b>', owner: 'Security team', evidence: 'The access list', reviewBy: '2999-01-01', internalId: 'c-1' }
    vi.stubGlobal('fetch', async () => Response.json({
      ...policy,
      rules: [
        { ...policy.rules[0], control },
        { ...policy.rules[0], id: 'reviewed', question: 'Who read the access list last?', control: { reviewBy: '2000-01-01' } },
        { ...policy.rules[0], id: 'link-check', question: 'Is every connection encrypted?', appliesTo: ['edge'], control: { owner: 'Network team' } },
      ],
    }))
    await importPolicy(url, openDialog)
    await useDiagram.getState().open(model([node('db1', 'database')]))

    // A field this version does not know is kept with the policy as it was imported, and is not said.
    expect(useUi.getState().importedPolicies[0]?.policy.rules[0]).toMatchObject({ control })
    const said = renderToStaticMarkup(<PolicySheet />)
    const parts = [...said.matchAll(/<details class="policy-control">[\s\S]*?<\/details>/g)].map(([part]) => part)
    expect(parts).toHaveLength(3)
    expect(parts[0]).toContain('<summary>Where this comes from</summary>')
    expect(parts[0]).toContain('<dt>Source</dt><dd>https://example.test/access-standard &lt;b&gt;4&lt;/b&gt;</dd>')
    expect(parts[0]).toContain('<dt>Owner</dt><dd>Security team</dd>')
    expect(parts[0]).toContain('<dt>Evidence</dt><dd>The access list</dd>')
    expect(parts[0]).toContain('<dt>Review by</dt><dd>2999-01-01</dd>')
    expect(parts[0]).not.toContain('internalId')
    expect(parts[1]).toContain('<dt>Review by</dt><dd>Was due for review on 2000-01-01</dd>')
    // A check the drawing has nothing to ask of still says where it comes from.
    expect(parts[2]).toContain('<dt>Owner</dt><dd>Network team</dd>')
    expect(parts.join(' ')).not.toContain('<a')
    expect(said).toContain('Is every connection encrypted?')
  })

  it('says nothing of where a check comes from where the policy does not', async () => {
    expect(await drawn([node('db1', 'database')])).not.toContain('Where this comes from')
  })

  it('refuses a policy file larger than 5 MiB before calling text()', async () => {
    const oversized = new File([new Uint8Array(MAX_RESOURCE_FILE_BYTES + 1)], 'huge.json', { type: 'application/json' })
    const readText = vi.spyOn(oversized, 'text')
    const before = useUi.getState()

    expect(await importPolicy(oversized, openDialog)).toEqual({
      ok: false,
      said: 'File: huge.json is larger than 5 MiB. Open a smaller file.',
    })
    expect(readText).not.toHaveBeenCalled()
    expect(useUi.getState()).toBe(before)
  })

  it('refuses a policy URL with Content-Length over 5 MiB before reading the body', async () => {
    const response = new Response('unused', { headers: { 'Content-Length': String(MAX_RESOURCE_FILE_BYTES + 1) } })
    const cancel = vi.spyOn(response.body!, 'cancel')
    const readText = vi.spyOn(response, 'text')
    vi.stubGlobal('fetch', vi.fn(async () => response))
    const before = useUi.getState()

    expect(await importPolicy(url, openDialog)).toEqual({
      ok: false,
      said: `URL: ${url} is larger than 5 MiB. Open a smaller file.`,
    })
    expect(cancel).toHaveBeenCalledOnce()
    expect(readText).not.toHaveBeenCalled()
    expect(useUi.getState()).toBe(before)
  })

  it.each([null, '12'])('refuses a streamed policy URL over 5 MiB with Content-Length %s and stops reading the stream', async (length) => {
    const chunks = [new Uint8Array(MAX_RESOURCE_FILE_BYTES), new Uint8Array(1), new Uint8Array(16)]
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks.shift()
        if (chunk) controller.enqueue(chunk)
        else controller.close()
      },
      cancel() { cancelled = true },
    }, { highWaterMark: 0 })
    const response = new Response(stream, { headers: length ? { 'Content-Length': length } : {} })
    vi.stubGlobal('fetch', vi.fn(async () => response))
    const before = useUi.getState()

    expect(await importPolicy(url, openDialog)).toEqual({
      ok: false,
      said: `URL: ${url} is larger than 5 MiB. Open a smaller file.`,
    })
    expect(cancelled).toBe(true)
    expect(chunks).toHaveLength(1)
    expect(useUi.getState()).toBe(before)
  })
})
