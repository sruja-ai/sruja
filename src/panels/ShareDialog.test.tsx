import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { noteShare, shareOf } from '../io/shareRecords.ts'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchTeamHead, shareFetchIs, shareServiceIs } from '../io/share.ts'
import { changeLinkAccess } from '../io/teamAccess.ts'
import { emptyModel } from '../model/defaults.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { hasPublishBase } from '../state/publishOffer.ts'
import { originOf, ownedRecordOf, setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { panelTest } from '../testing/panelTest.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { ShareDialog } from './ShareDialog.tsx'
import { publishTeamUpdate } from './shareFlows.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true, callback: true }),
}))
// The card and the directory listing keep state of their own, which is not what these tests are about.
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ title, children }: { title: string; children: React.ReactNode }) => <div aria-label={title}>{children}</div> }))
vi.mock('./DirectoryListingControl.tsx', () => ({ DirectoryListingControl: () => null }))

const panel = panelTest(() => renderToStaticMarkup(<ShareDialog />))
const { draw, click } = panel

const ID = 'abcdefghijklmnop'
const DOMAIN = 'acme.example'
const DIAGRAM = 'open-copy'
const ORIGINAL = firebaseAuth()
const { toShare, openTeamVersion, share } = useDiagrams.getState()
const ACTIONS = { toShare, openTeamVersion, share }
const MODEL = { ...emptyModel(), nodes: [{ id: 'core', name: 'Orders', type: 'service', props: {} }] }
const SHARE = { title: 'Orders', days: 90 as const, note: '', summary: '', lastSeen: null, diagram: MODEL }

let service: ReturnType<typeof fakeTeamService>
let signedIn: SignedIn | null
const listeners = new Set<(who: SignedIn | null) => void>()

function signIn(uid: string | null) {
  signedIn = uid === null ? null : { uid, hd: DOMAIN, email: `${uid}@${DOMAIN}` }
  for (const listen of listeners) listen(signedIn)
}

/** Draws the sheets again from nothing, as the page does when the signed-in account changes. */
function remount() {
  panel.dispose()
  panel.reset()
  return draw()
}

const see = (text: string) => vi.waitFor(() => expect(draw()).toContain(text))

beforeEach(async () => {
  panel.reset()
  listeners.clear()
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  })
  vi.stubGlobal('window', { location: { href: 'https://sruja.test/' } })
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null }))
  useDiagrams.setState({ id: DIAGRAM })
  useDiagram.setState({ model: MODEL })
  useUi.setState({ sharing: false, publishing: false, linkSettings: null })
  service = fakeTeamService()
  for (const uid of ['ana', 'ben', 'cam']) service.signUp(uid, DOMAIN)
  signIn('ana')
  firebaseAuthIs({
    ...ORIGINAL, available: true, current: () => signedIn, idToken: async () => signedIn?.uid ?? null,
    whenChanged: (heard) => {
      listeners.add(heard)
      heard(signedIn)
      return () => { listeners.delete(heard) }
    },
  })
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  expect((await sendTeamShare(ID, SHARE, 'ana')).ok).toBe(true)
  setOrigin(DIAGRAM, { share: ID, version: 1 })
})

afterEach(() => {
  panel.dispose()
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
  vi.unstubAllGlobals()
  // A test that replaces a store action leaves it replaced for the next one unless the actions are put back.
  useDiagrams.setState(ACTIONS)
})

const keepBaseFor = (uid: string) =>
  setTeamLinkRecord(ID, { version: 1, note: '', summary: '', diagramJson: JSON.stringify(MODEL), publishedAt: new Date().toISOString(), title: 'Orders', days: 90, publisherUid: uid })

it('shows the first link when a reopened form submits after that creation finishes', async () => {
  const fresh = 'unshared-diagram'
  useDiagrams.setState({ id: fresh })
  const sent = promiseGate()
  const release = promiseGate()
  const requests: string[] = []
  shareFetchIs(async (input, init) => {
    if (init?.method === 'PUT') {
      requests.push(new URL(String(input)).pathname)
      if (requests.length === 1) {
        sent.resolve()
        await release.promise
      }
    }
    return service.request(input, init)
  })
  const select = (id: string | undefined, value?: string) => {
    const input = vi.mocked(jsxDEV).mock.calls
      .filter(([tag]) => tag === 'input')
      .map(([, props]) => props as { id?: string; value?: string; onChange?: () => void })
      .find((props) => props.id === id && props.value === value)
    expect(input?.onChange).toBeTypeOf('function')
    input?.onChange?.()
    draw()
  }
  useUi.setState({ sharing: true })
  draw()
  await see('My team')
  // The make of a link waits for the service's answer; here it stands only a moment, and the submit goes after it.
  await vi.waitFor(() => expect(draw()).not.toContain('Getting ready to make a link'))
  select('share-mode-team')
  click('Make the link')
  await sent.promise
  try {
    useUi.setState({ sharing: false })
    remount()
    useUi.setState({ sharing: true })
    draw()
    await see('My team')
    await vi.waitFor(() => expect(draw()).not.toContain('Getting ready to make a link'))
    select('share-mode-team')
    select(undefined, 'named')
    await see('Only you can open it at first')
  } finally {
    release.resolve()
  }
  const first = requests[0]!.split('/').at(-1)
  await vi.waitFor(() => expect(originOf(fresh)).toEqual({ share: first, version: 1 }))
  click('Make the link')
  await see('The team link')
  expect(requests).toHaveLength(1)
  expect(originOf(fresh)).toEqual({ share: first, version: 1 })
  expect(draw()).toContain(`#s=${first}`)
})

it.each(['cam', null])('closes Publish when the account changes to %s, so Share opens again', async (next) => {
  keepBaseFor('ana')
  useUi.setState({ publishing: true })
  draw()
  await see('Publish update')
  signIn(next)
  remount()
  expect(useUi.getState().publishing).toBe(false)
  useUi.setState({ sharing: true })
  remount()
  await see('aria-label="Share')
})

it.each(['named', 'workspace'] as const)('withdraws Publish in the open sheet once the access answer says it is gone, on a %s link', async (audience) => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'accept-invitation' }, 'ben')
  signIn('ben')
  keepBaseFor('ben')
  // The access controls load on demand. Once they have, a new sheet asks for the access at once.
  useUi.setState({ publishing: true })
  draw()
  await see('Publish update')
  await new Promise((done) => setTimeout(done, 0))
  await changeLinkAccess(ID, { action: 'set-audience', audience }, 'ana')
  await changeLinkAccess(ID, { action: 'remove', email: 'ben@acme.example' }, 'ana')
  const sent = vi.fn(service.request)
  shareFetchIs(sent)
  remount()
  await see('You can no longer publish to this team link')
  expect(() => panel.button('Publish update')).toThrow('Missing button')
  expect(draw()).not.toContain('Reload the latest')
  expect(sent.mock.calls.filter(([, init]) => init?.method === 'PUT')).toEqual([])
  expect(useDiagram.getState().model).toEqual(MODEL)
  expect(useUi.getState().publishing).toBe(true)
  click('Close')
  expect(useUi.getState().publishing).toBe(false)
  expect(hasPublishBase(DIAGRAM)).toBe(false)
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 1 })
})

it('publishes nothing when the audience changed under the open sheet, and shows the new one before the next try', async () => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  await changeLinkAccess(ID, { action: 'add-reader', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'accept-invitation' }, 'ben')
  signIn('ben')
  keepBaseFor('ben')
  useUi.setState({ publishing: true })
  draw()
  await see('Only the owner, accepted publishers and named readers can open this link.')
  const version = async () => {
    const head = await fetchTeamHead(ID, 'ben')
    return head.ok ? head.value.version : null
  }

  await changeLinkAccess(ID, { action: 'set-audience', audience: 'workspace' }, 'ana')
  click('Publish update')
  await see('Who can open this link has just changed, so nothing was published.')
  await see('Everyone in your Workspace can open this link.')
  expect(await version()).toBe(1)

  click('Publish update')
  await vi.waitFor(async () => expect(await version()).toBe(2))
  await vi.waitFor(() => expect(draw()).not.toContain('nothing was published'))
})

it('withdraws the previous audience when the service contradicts it and the recheck gets no answer', async () => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  keepBaseFor('ana')
  useUi.setState({ publishing: true })
  draw()
  await see('Only the owner, accepted publishers and named readers can open this link.')
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'workspace' }, 'ana')
  const refresh = promiseGate()
  const refreshing = promiseGate()
  const sent = vi.fn<typeof fetch>(async (input, init) => {
    if (init?.method === 'GET' && String(input).endsWith('/access')) {
      refreshing.resolve()
      await refresh.promise
      throw new Error('offline')
    }
    return service.request(input, init)
  })
  shareFetchIs(sent)
  click('Publish update')
  await refreshing.promise
  try {
    expect(draw()).not.toContain('named readers can open this link')
    expect(panel.button('Publish update')).toMatchObject({ 'aria-disabled': true })
  } finally {
    refresh.resolve()
  }
  await see('Could not check access with the share service')
  expect(draw()).not.toContain('named readers can open this link')
  click('Publish update')
  expect(sent.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
  shareFetchIs(service.request)
  click('Try again')
  await see('Everyone in your Workspace can open this link.')
  click('Publish update')
  await see('This copy is based on version 2.')
})

it('withdraws owner details when a channel removal is restricted and the next access read has no answer', async () => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  await changeLinkAccess(ID, { action: 'add-reader', email: 'cam@acme.example' }, 'ana')
  const row = { id: ID, title: 'Orders', expiresAt: '', mode: 'team' as const }
  const hooks = [{ n: 2, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }]
  let revoked = false
  shareFetchIs(async (input, init) => {
    const path = new URL(String(input)).pathname
    if (path.endsWith('/hooks') && init?.method === 'GET') return Response.json({ hooks })
    if (path.endsWith('/hooks/2') && init?.method === 'DELETE') {
      revoked = true
      return Response.json({ error: 'restricted' }, { status: 403 })
    }
    if (revoked && path.endsWith('/access')) throw new Error('offline')
    return service.request(input, init)
  })
  useUi.setState({ linkSettings: row })
  draw()
  await see('Remove reader cam@acme.example')
  await see('hooks.slack.com')
  click('Remove')
  await see('Could not check access with the share service')
  const restricted = draw()
  expect(restricted).not.toContain('settings-title')
  expect(restricted).not.toContain('cam@acme.example')
  expect(restricted).not.toContain('hooks.slack.com')
  expect(restricted).not.toContain('Stop sharing')
  revoked = false
  click('Try again')
  await see('Remove reader cam@acme.example')
})

it.each([true, false])('withdraws owner details when Stop sharing is refused after handover (current origin: %s)', async (currentOrigin) => {
  if (!currentOrigin) useDiagrams.setState({ id: 'unrelated-diagram' })
  expect((await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')).ok).toBe(true)
  for (const uid of ['ben', 'cam']) {
    expect((await changeLinkAccess(ID, { action: 'add-reader', email: `${uid}@acme.example` }, 'ana')).ok).toBe(true)
  }
  expect((await changeLinkAccess(ID, { action: 'offer', email: 'ben@acme.example' }, 'ana')).ok).toBe(true)
  const row = { id: ID, title: 'Orders', expiresAt: '', mode: 'team' as const }
  useUi.setState({ linkSettings: row })
  draw()
  await see('Remove reader cam@acme.example')
  click('Stop sharing')
  expect((await changeLinkAccess(ID, { action: 'accept-ownership' }, 'ben')).ok).toBe(true)
  expect((await changeLinkAccess(ID, { action: 'remove-reader', email: 'ana@acme.example' }, 'ben')).ok).toBe(true)
  let response: Response | undefined
  shareFetchIs(async (input, init) => {
    if (init?.method === 'GET' && String(input).endsWith('/access')) throw new Error('offline')
    const back = await service.request(input, init)
    if (init?.method === 'DELETE') response = back.clone()
    return back
  })
  click('Stop the link')
  await vi.waitFor(() => expect(response?.status).toBe(403))
  expect(await response?.json()).toEqual({ error: 'word' })
  await see('Could not check access with the share service')
  const restricted = draw()
  for (const stale of ['settings-title', 'cam@acme.example', 'Stop sharing', 'Stop the link']) expect(restricted).not.toContain(stale)
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 1 })
})

it('shows the current audience to the owner before renewing an expired link', async () => {
  let now = Date.now()
  service = fakeTeamService(() => now)
  service.signUp('ana', DOMAIN)
  const sent = vi.fn(service.request)
  shareFetchIs(sent)
  expect((await sendTeamShare(ID, { ...SHARE, audience: 'named' }, 'ana')).ok).toBe(true)
  expect((await changeLinkAccess(ID, { action: 'set-audience', audience: 'workspace' }, 'ana')).ok).toBe(true)
  keepBaseFor('ana')
  now += 91 * 86_400_000
  service.signUp('ana', DOMAIN)
  sent.mockClear()
  useUi.setState({ publishing: true })
  draw()
  await see('Everyone in your Workspace can open this link.')
  expect(sent.mock.calls.map(([input]) => String(input))).toContain(`https://share.example/s/${ID}/access?for=renewal`)
  expect(sent.mock.calls.filter(([, init]) => init?.method === 'PUT')).toEqual([])
  click('Publish update')
  await see('This copy is based on version 2.')
  const renewal = sent.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1]
  expect(renewal?.headers).toMatchObject({ 'If-Match': '1' })
  expect(JSON.parse(String(renewal?.body))).toMatchObject({ audience: 'workspace' })
})

it('tells a publisher to ask the owner when the press finds their last right gone, and shows no title after it', async () => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'accept-invitation' }, 'ben')
  signIn('ben')
  keepBaseFor('ben')
  useDiagrams.setState({ name: 'My copy' })
  useUi.setState({ publishing: true })
  draw()
  await see('Everyone in your Workspace can open this link.')
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  await changeLinkAccess(ID, { action: 'remove', email: 'ben@acme.example' }, 'ana')
  click('Publish update')
  await see('You can no longer publish to this team link')
  await see('Ask the owner to add you as a reader')
  expect(draw()).not.toContain('Orders')
  click('Share a copy…')
  await see('My team')
  vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as { id?: string; onChange?: () => void }).find(({ id }) => id === 'share-mode-team')?.onChange?.()
  await see('How long the link works')
  expect(draw()).toContain('value="My copy"')
  expect(draw()).not.toContain('Orders')
})

it('stops offering Publish to the earlier owner once the open sheet has withdrawn it after a handover', async () => {
  await changeLinkAccess(ID, { action: 'offer', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'accept-ownership' }, 'ben')
  keepBaseFor('ben')
  keepBaseFor('ana')
  useUi.setState({ publishing: true })
  draw()
  await see('You can no longer publish to this team link')
  click('Close')
  expect(hasPublishBase(DIAGRAM)).toBe(false)
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 1 })
  signIn('ben')
  expect(hasPublishBase(DIAGRAM)).toBe(true)
})

it('hides an invitation and its audience on a restricted Watch even without a refresh response', async () => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  signIn('ben')
  useUi.setState({ sharing: true })
  draw()
  await see('ana@acme.example invited you to publish')
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  const refresh = promiseGate()
  const refreshing = promiseGate()
  shareFetchIs(async (input, init) => {
    if (init?.method === 'GET' && String(input).endsWith('/access')) {
      refreshing.resolve()
      await refresh.promise
      throw new Error('offline')
    }
    return service.request(input, init)
  })
  click('Watch')
  await refreshing.promise
  try {
    expect(draw()).not.toMatch(/ana@acme.example|Accept invitation|Everyone in your Workspace/)
    expect(panel.button('Watch')).toMatchObject({ 'aria-disabled': true })
  } finally {
    refresh.resolve()
  }
  await see('Could not check access with the share service')
  expect(draw()).not.toMatch(/ana@acme.example|Accept invitation|Everyone in your Workspace/)
  expect(panel.button('Watch')).toMatchObject({ 'aria-disabled': true })
  shareFetchIs(service.request)
  await changeLinkAccess(ID, { action: 'add-reader', email: 'ben@acme.example' }, 'ana')
  click('Try again')
  await see('ana@acme.example invited you to publish')
  expect(panel.button('Watch')).not.toMatchObject({ 'aria-disabled': true })
  expect(draw()).not.toContain('Ask the owner')
  click('Watch')
  await see('Watching')
})

it('remembers a publish the service took while another diagram was opened, and says nothing on its sheet', async () => {
  keepBaseFor('ana')
  shareFetchIs(async (input, init) => {
    const reply = await service.request(input, init)
    if (init?.method === 'PUT') useDiagrams.setState({ id: 'elsewhere' })
    return reply
  })
  const say = vi.fn()
  const team = { url: '', until: '', version: 1, publishing: false, conflict: false, note: 'Mine', summary: null }
  await publishTeamUpdate({ id: ID, diagramId: DIAGRAM, title: '', note: 'Mine', team }, say)
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 2 })
  expect(ownedRecordOf(ID)).toMatchObject({ version: 2, note: 'Mine' })
  expect(say.mock.lastCall?.[0]).toMatchObject({ publishing: true })
})

it('says access is lost when the version to publish on may no longer be read', async () => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  signIn('ben')
  const say = vi.fn()
  const team = { url: '', until: '', version: 1, publishing: false, conflict: false, note: 'Mine', summary: null }
  await publishTeamUpdate({ id: ID, diagramId: DIAGRAM, title: '', note: 'Mine', team }, say)
  expect(say.mock.lastCall).toEqual([{ ...team, accessLost: true }, expect.stringContaining('You can no longer publish')])
})

it('says in Share that the service does not answer when Publish cannot open', async () => {
  keepBaseFor('ana')
  shareFetchIs(async () => { throw new Error('offline') })
  useUi.setState({ publishing: true })
  draw()
  await see('did not answer')
  expect(useUi.getState()).toMatchObject({ publishing: false, sharing: true })
})

it('keeps the retry on screen when the version cannot be read after accepting ownership', async () => {
  await changeLinkAccess(ID, { action: 'offer', email: 'ben@acme.example' }, 'ana')
  signIn('ben')
  useUi.setState({ sharing: true })
  // The access controls load on demand. Once they have, the sheet draws them at once.
  draw()
  await see('Accept ownership')
  remount()
  await see('Accept ownership')

  shareFetchIs((input, init) => String(input).includes('/versions/') ? Promise.reject(new Error('offline')) : service.request(input, init))
  click('Accept ownership')
  await see('Try again')
  expect(draw()).toContain('Manage access in')
  expect(ownedRecordOf(ID)).toBeNull()

  shareFetchIs(service.request)
  click('Try again')
  await vi.waitFor(() => expect(ownedRecordOf(ID)).toMatchObject({ version: 1, publisherUid: 'ben' }))
  await vi.waitFor(() => expect(draw()).not.toContain('Try again'))
  expect(draw()).toContain('Manage access in')
})

it('still stops the link of a diagram that was emptied, and offers no first link for one', async () => {
  useDiagram.setState({ model: emptyModel() })
  useUi.setState({ sharing: true })
  expect(draw()).toContain('There is nothing to share yet')

  noteShare(DIAGRAM, { id: 'anonymous-link-1', key: 'K'.repeat(43), word: 'W'.repeat(43), expiresAt: '2027-01-01T00:00:00Z', of: '' })
  remount()
  await see('Stop sharing')
  const sent = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
  shareFetchIs(sent)
  click('Stop sharing')
  draw()
  click('Stop the link')
  await see('There is nothing to share yet')
  expect(sent.mock.calls.flatMap(([to, init]) => (init?.method === 'DELETE' ? [to] : []))).toEqual([expect.stringContaining('anonymous-link-1')])
  expect(shareOf(DIAGRAM)).toBeNull()
})

it('offers a link that was made after Share closed and could not be kept', async () => {
  let answer: (made: { ok: true; link: string; expiresAt: string; remembered: boolean }) => void = () => undefined
  vi.spyOn(useDiagrams.getState(), 'share').mockReturnValue(new Promise((done) => { answer = done }))
  useDiagrams.setState({ id: 'unshared' })
  useUi.setState({ sharing: true, toasts: [] })
  draw()
  await vi.waitFor(() => {
    draw()
    expect(panel.button('Make a link').disabled).toBe(false)
  })
  click('Make a link')
  panel.dispose()
  answer({ ok: true, link: 'https://sruja.test/#s=made', expiresAt: '2027-03-01T00:00:00.000Z', remembered: false })
  await vi.waitFor(() => expect(useUi.getState().toasts).toMatchObject([{ stays: true, action: { label: 'Copy link' } }]))

  // Neither way of copying works here, and pressing the button takes the message away.
  const [message] = useUi.getState().toasts
  message!.action!.run()
  useUi.getState().dismissToast(message!.id)
  await vi.waitFor(() => expect(useUi.getState().toasts).toMatchObject([{ stays: true, detail: 'https://sruja.test/#s=made', message: expect.stringContaining('copy it yourself') }]))
})

/** Wires the fake service with both Turnstile keys, so its `/config` answers with a site key. */
const checkedService = () => {
  const checked = fakeTeamService(Date.now, false, { TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret' })
  shareFetchIs(checked.request)
  return checked
}

it('asks a guest for the check before a first link', async () => {
  checkedService()
  signIn(null)
  useUi.setState({ sharing: true })
  await see('share__check')
  expect(panel.button('Make a link').disabled).toBe(true)
})

it('asks a signed-in person for no check and makes the link at once', async () => {
  const checked = checkedService()
  checked.signUp('ana', DOMAIN)
  signIn('ana')
  useUi.setState({ sharing: true })
  await vi.waitFor(() => {
    draw()
    expect(panel.button('Make a link').disabled).toBe(false)
  })
  expect(draw()).not.toContain('share__check')
  let bearer: string | null = null
  shareFetchIs(async (input, init) => {
    if (init?.method === 'PUT') bearer = new Request(input, init).headers.get('Authorization')
    return checked.request(input, init)
  })
  click('Make a link')
  // The made link's own field stands beside the copy's: the input is there only once a link was made.
  await see('id="share-link"')
  expect(bearer).toBe('Bearer ana')
})

it('leaves the sheet free to try again when the send throws', async () => {
  signIn('ana')
  useUi.setState({ sharing: true })
  await vi.waitFor(() => {
    draw()
    expect(panel.button('Make a link').disabled).toBe(false)
  })
  vi.spyOn(useDiagrams.getState(), 'share').mockRejectedValue(new TypeError('no line'))
  click('Make a link')
  await see('The share service did not answer. Nothing was sent.')
  expect(panel.button('Make a link').disabled).toBe(false)
})

it('asks a GitHub sign-in the service has not confirmed for the check, like a guest', async () => {
  checkedService()
  signedIn = { uid: 'gh', hd: null, email: 'gh@acme.example', provider: 'github', sessionFailed: true }
  for (const listen of listeners) listen(signedIn)
  useUi.setState({ sharing: true })
  await see('share__check')
  expect(panel.button('Make a link').disabled).toBe(true)
})

/** Opens Publish on version 1 and publishes after someone else has published version 2. */
async function publishOntoNewer() {
  keepBaseFor('ana')
  expect((await sendTeamShare(ID, { ...SHARE, lastSeen: 1 }, 'ana')).ok).toBe(true)
  vi.spyOn(useDiagrams.getState(), 'toTeamJson').mockReturnValue(JSON.stringify({ diagrams: [{ id: DIAGRAM, name: 'Orders', model: MODEL }] }))
  useUi.setState({ publishing: true })
  draw()
  await see('Publish update')
  click('Publish update')
  await see('Reload the latest')
}

it('shows no link in Share a copy after a reload, since the one it had is for the other diagram', async () => {
  noteShare(DIAGRAM, { id: 'ponmlkjihgfedcba', key: 'K'.repeat(43), word: 'W'.repeat(43), expiresAt: '2027-03-01T00:00:00.000Z', of: 'earlier' })
  expect(shareOf(DIAGRAM)).not.toBeNull()
  vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockImplementation(async () => {
    useDiagrams.setState({ id: 'latest-copy' })
    return true
  })
  await publishOntoNewer()
  click('Reload the latest')
  await see('The latest opens beside this one')
  click('Share a copy…')
  await see('Make a link')
  expect(draw()).not.toContain('ponmlkjihgfedcba')
})

it('measures the latest version after a reload, so a smaller diagram can be shared', async () => {
  const { toShare } = useDiagrams.getState()
  const isLatest = () => useDiagrams.getState().id === 'latest-copy'
  vi.spyOn(useDiagrams.getState(), 'toShare').mockImplementation((include) => ({ ...toShare(include), size: isLatest() ? 1 : Number.MAX_SAFE_INTEGER }))
  vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockImplementation(async () => {
    useDiagrams.setState({ id: 'latest-copy' })
    return true
  })
  await publishOntoNewer()
  click('Reload the latest')
  await see('The latest opens beside this one')
  click('Share a copy…')
  await see('Make a link')
  expect(draw()).not.toContain('too large')
})

/** The key React last knew the open form by. Another key draws the form again from nothing. */
const formKey = () => vi.mocked(jsxDEV).mock.calls.findLast(([part]) => typeof part === 'function' && part.name === 'ShareForm')?.[2]

it('keeps the sheet and the note typed in it when Reload the latest opens another diagram', async () => {
  vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockImplementation(async () => {
    useDiagrams.setState({ id: 'latest-copy' })
    return true
  })
  await publishOntoNewer()
  const before = formKey()
  expect(before).toBeDefined()
  const note = vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as { id?: string; onChange?: (event: unknown) => void }).find(({ id }) => id === 'share-note')
  note?.onChange?.({ target: { value: 'Orders now has an outbox.' } })
  draw()
  click('Reload the latest')
  await see('The latest opens beside this one')
  expect(formKey()).toBe(before)
  expect(draw()).toContain('value="Orders now has an outbox."')
})

it('asks again who can open the link when the latest opens before that was answered', async () => {
  await publishOntoNewer()
  let answer = () => {}
  const waiting = new Promise<void>((resolve) => { answer = resolve })
  let reads = 0
  shareFetchIs(async (input, init) => {
    if (String(input).endsWith('/access') && ++reads === 1) await waiting
    return service.request(input, init)
  })
  let isOpened: (opened: boolean) => void = () => {}
  vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockImplementation(() => new Promise((done) => { isOpened = done }))
  // The account is heard of again, which reads the access again.
  signIn(null)
  signIn('ana')
  await vi.waitFor(() => expect(reads).toBe(1))
  click('Reload the latest')
  await vi.waitFor(() => expect(useDiagrams.getState().openTeamVersion).toHaveBeenCalled())
  useDiagrams.setState({ id: 'latest-copy' })
  isOpened(true)
  answer()
  await see('The latest opens beside this one')
  await vi.waitFor(() => expect(draw()).not.toContain('Checking who can open this link'))
  expect(draw()).not.toContain('aria-disabled="true"')
})

it('runs one reload at a time, and no publish beside it, so a late one cannot bring the old version back', async () => {
  await publishOntoNewer()
  const openings: ((opened: boolean) => void)[] = []
  vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockImplementation(() => new Promise((done) => openings.push(done)))
  const sent = vi.fn(service.request)
  shareFetchIs(sent)
  // The buttons as they were drawn before the first press, which is what a second press in the same moment reaches.
  const [reload, publish] = [panel.button('Reload the latest'), panel.button('Publish update')]
  reload.onClick?.()
  reload.onClick?.()
  publish.onClick?.()
  await see('Opening the latest…')
  await vi.waitFor(() => expect(openings).toHaveLength(1))
  click('Publish update')
  expect(sent).toHaveBeenCalledOnce()

  useDiagrams.setState({ id: 'latest-copy' })
  openings[0]!(true)
  await see('The latest opens beside this one')
  expect(draw()).not.toContain('Someone published a newer version')
  expect(ownedRecordOf(ID)?.version).toBe(2)

  // The next publish is of the latest, and may be sent again.
  sent.mockClear()
  click('Publish update')
  await vi.waitFor(() => expect(sent.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true))
  expect(sent.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1]?.headers).toMatchObject({ 'If-Match': '2' })
})

it('opens Share as the public link was last sent, and never opens Publish with evidence chosen', async () => {
  const withEvidence = { ...MODEL, nodes: [{ ...MODEL.nodes[0]!, props: { instances: 2 }, evidence: { instances: { origin: 'human' as const, actor: 'Asha' } } }] }
  useDiagram.setState({ model: withEvidence })
  noteShare(DIAGRAM, { id: 'publiclinkabcdef', key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: '2030-01-01T00:00:00.000Z', of: useDiagrams.getState().toShare(true).of })
  const evidenceBox = () => draw().split('<').find((tag) => tag.includes('id="share-include-evidence"'))

  useUi.setState({ sharing: true })
  draw()
  await see('id="share-link"')
  expect(evidenceBox()).toContain('checked')
  expect(draw()).not.toContain('The diagram has changed since this link was made')

  keepBaseFor('ana')
  useUi.setState({ sharing: false, publishing: true })
  remount()
  await see('id="share-include-evidence"')
  await see('Publish update')
  expect(evidenceBox()).not.toContain('checked')
})

it('starts the form again, without the title typed in it, when the same account signs in with the other provider', () => {
  const formKey = () => vi.mocked(jsxDEV).mock.calls.find(([part]) => typeof part === 'function' && part.name === 'ShareForm')?.[2]
  const google = signedIn!
  const tell = (who: SignedIn) => {
    signedIn = who
    for (const listen of [...listeners]) listen(who)
    draw()
    return formKey()
  }
  useUi.setState({ sharing: true })
  draw()
  const first = formKey()
  expect(first).toBeTruthy()
  // A token refresh keeps the draft.
  expect(tell({ ...google })).toBe(first)
  expect(tell({ ...google, hd: null, provider: 'github', personalGithub: true })).not.toBe(first)
  expect(tell(google)).toBe(first)
})
