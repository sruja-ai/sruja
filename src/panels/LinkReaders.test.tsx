import { endTeamShare } from '../io/ownedShares.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchTeamShare, shareFetchIs, shareServiceIs } from '../io/share.ts'
import { changeLinkAccess, fetchLinkAccess } from '../io/teamAccess.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { ownedRecordOf, originOf, teamLinkRecordOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { emptyModel } from '../model/defaults.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { LinkAccessOwner } from './LinkAccessOwner.tsx'
import { makeTeamLink } from './makeTeamLink.ts'
import { needsReader } from './linkAccessRequest.ts'
import { openVersionAt } from './linkOpen.ts'

const original = firebaseAuth()
const domain = 'work.example'
const owner = { uid: 'ana', hd: domain, email: 'ana@work.example' }
const diagram = emptyModel()
const creation = { diagramId: 'one', diagramJson: JSON.stringify(diagram), title: 'Private orders', days: 30 as const }
let service: ReturnType<typeof fakeTeamService>
beforeEach(() => {
  service = fakeTeamService()
  service.signUp('ana', domain)
  service.signUp('ben', domain)
  service.signUp('cat', 'elsewhere.example')
  firebaseAuthIs({ ...original, available: true, current: () => owner, idToken: async () => owner.uid })
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  })
})
afterEach(() => {
  firebaseAuthIs(original)
  shareServiceIs(null)
  shareFetchIs(fetch)
  vi.unstubAllGlobals()
})

it('creates a restricted link with a single request, then publishes without changing who can read', async () => {
  const send = vi.fn(service.request)
  shareFetchIs(send)
  const made = await makeTeamLink({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  expect(send).toHaveBeenCalledOnce()
  expect(await fetchTeamShare(made.id, 'ben')).toEqual({ ok: false, reason: 'restricted' })
  expect(await fetchTeamShare(made.id, 'cat')).toEqual({ ok: false, reason: 'team' })
  expect(await sendTeamShare(made.id, { ...creation, diagram, expectedAudience: 'named', note: '', summary: '', lastSeen: 1 }, 'ana')).toMatchObject({ ok: true })
  expect(await fetchTeamShare(made.id, 'ben')).toEqual({ ok: false, reason: 'restricted' })
  const lookup = await fetchLinkAccess(made.id, 'ana')
  if (!lookup.ok || !lookup.value.owned) throw new Error('Missing owner access')
  expect(needsReader(lookup.value.owned, 'ben@work.example')).toBe(true)
  expect(await changeLinkAccess(made.id, { action: 'add-reader', email: 'cat@elsewhere.example' }, 'ana')).toMatchObject({ ok: false, status: 400 })
})

it('keeps Workspace access by default and tells a publisher only what the service confirmed', async () => {
  const made = await makeTeamLink(creation)
  if (!made.ok) throw new Error(made.trouble)
  expect((await fetchTeamShare(made.id, 'ben')).ok).toBe(true)
  await changeLinkAccess(made.id, { action: 'invite', email: 'ben@work.example' }, 'ana')
  await changeLinkAccess(made.id, { action: 'accept-invitation' }, 'ben')
  const restricted = await changeLinkAccess(made.id, { action: 'set-audience', audience: 'named' }, 'ana')
  if (!restricted.ok || !restricted.value?.owned) throw new Error('Missing owner access')
  expect(needsReader(restricted.value.owned, 'Ben@WORK.example')).toBe(false)
  expect(await fetchLinkAccess(made.id, 'ben')).toEqual({ ok: true, value: { part: 'publisher', audience: 'named', revision: expect.any(String) } })
  shareFetchIs(async () => Response.json({ part: 'publisher', owned: restricted.value?.owned }))
  expect(await fetchLinkAccess(made.id, 'ben')).toEqual({ ok: true, value: { part: 'publisher' } })
})

it('shows both accounts after a handover and removes them together by address', async () => {
  const made = await makeTeamLink({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  const email = 'shared@work.example'
  service.signUp('cam', domain, email)
  await changeLinkAccess(made.id, { action: 'add-reader', email }, 'ana')
  expect((await fetchTeamShare(made.id, 'cam')).ok).toBe(true)
  service.signUp('ana', domain, email)
  const next = 'ben@work.example'
  await changeLinkAccess(made.id, { action: 'add-reader', email: next }, 'ana')
  await changeLinkAccess(made.id, { action: 'offer', email: next }, 'ana')
  const accepted = await changeLinkAccess(made.id, { action: 'accept-ownership' }, 'ben')
  if (!accepted.ok || !accepted.value?.owned) throw new Error('Missing handover')
  const { owned } = accepted.value
  expect(owned.readers).toEqual([{ email, bound: true }, { email, bound: true, role: 'viewer' }])
  const html = renderToStaticMarkup(<LinkAccessOwner owned={owned} busy={false} change={() => {}} />)
  expect(html).toContain('Removing this address removes both readers')
  expect(html.match(/aria-label="Remove both readers/g)).toHaveLength(1)
  expect(html.match(/· Account linked</g)).toHaveLength(2)
  await changeLinkAccess(made.id, { action: 'remove-reader', email }, 'ben')
  for (const uid of ['ana', 'cam']) expect(await fetchTeamShare(made.id, uid)).toEqual({ ok: false, reason: 'restricted' })
})

it('drops a forwarded link response on sign-out and tells a denied colleague only how to ask for access', async () => {
  const made = await makeTeamLink({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  const link = { id: made.id, key: null }
  const clear = vi.fn()
  const open = () => useDiagrams.getState().openShared(link, clear)
  const initial = useDiagrams.getState().id
  useUi.setState({ toasts: [] })
  let signedIn = true
  firebaseAuthIs({ ...original, available: true, current: () => signedIn ? owner : null, idToken: async () => 'ana' })
  shareFetchIs(async (input, init) => {
    const reply = await service.request(input, init)
    signedIn = false
    return reply
  })
  await open()
  expect(clear).not.toHaveBeenCalled()
  expect(useUi.getState().toasts).toEqual([])
  shareFetchIs(service.request)
  firebaseAuthIs({ ...original, available: true, current: () => ({ ...owner, uid: 'ben' }), idToken: async () => 'ben' })
  await open()
  expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual(['Ask the owner to add you as a reader of this team link.'])
  expect(useDiagrams.getState().id).toBe(initial)
  expect(clear).not.toHaveBeenCalled()
})

const github = { uid: 'ana', hd: null, email: 'ana@work.example', provider: 'github', personalGithub: true } as const

it.each([['Google to GitHub', owner, github], ['GitHub to Google', github, owner]])('does not open a diagram that arrives after the same account switched from %s', async (_label, before, after) => {
  const made = await makeTeamLink(creation)
  if (!made.ok) throw new Error(made.trouble)
  let who: typeof owner | typeof github = before
  let next = after
  firebaseAuthIs({ ...original, available: true, current: () => who, idToken: async () => 'ana' })
  shareFetchIs(async (input, init) => {
    const reply = await service.request(input, init)
    who = next
    return reply
  })
  const clear = vi.fn()
  const count = useDiagrams.getState().listing.length
  await useDiagrams.getState().openShared({ id: made.id, key: null }, clear)
  expect(clear).not.toHaveBeenCalled()
  expect(useDiagrams.getState().listing).toHaveLength(count)
  // The same answer is opened when the sign-in stays as it is.
  who = next = before
  await useDiagrams.getState().openShared({ id: made.id, key: null }, clear)
  expect(clear).toHaveBeenCalledOnce()
})

it('sends nothing when the account changes first, and remembers a link the service made whatever happens next', async () => {
  let who = owner
  const sent = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = await service.request(input, init)
    who = { ...owner, uid: 'ben' }
    return reply
  })
  shareFetchIs(sent)
  const idToken = vi.fn(async () => { who = { ...owner, uid: 'ben' }; return 'ana' })
  firebaseAuthIs({ ...original, available: true, current: () => who, idToken })
  expect((await makeTeamLink(creation)).ok).toBe(false)
  expect(sent).not.toHaveBeenCalled()

  who = owner
  idToken.mockResolvedValue('ana')
  const made = await makeTeamLink({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  expect(originOf(creation.diagramId)).toEqual({ share: made.id, version: 1 })
  expect(teamLinkRecordOf(made.id)).toMatchObject({ publisherUid: 'ana' })
})

const isMake = (init?: RequestInit) => init?.method === 'PUT'
const offline = async (): Promise<Response> => { throw new Error('offline') }

/** Makes links as the page does after a reload: another copy of the modules, with only the storage left. */
async function reloaded(answers: typeof fetch = service.request) {
  vi.resetModules()
  const auth = await import('../io/firebaseAuth.ts')
  auth.firebaseAuthIs({ ...original, available: true, current: () => owner, idToken: async () => owner.uid })
  const share = await import('../io/share.ts')
  share.shareServiceIs('https://share.example')
  share.shareFetchIs(answers)
  return (await import('./makeTeamLink.ts')).makeTeamLink
}

it('makes no link that arrives after its answer was given up, and another on the next try', async () => {
  let arrive = offline
  shareFetchIs(async (input, init) => {
    if (!isMake(init)) return service.request(input, init)
    arrive = () => service.request(input, init)
    return offline()
  })
  expect(await makeTeamLink(creation)).toEqual({ ok: false, trouble: expect.stringContaining('no link was made') })
  expect((await arrive()).status).toBe(403)
  shareFetchIs(service.request)
  const made = await makeTeamLink({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  expect(made.version).toBe(1)
  expect(await fetchTeamShare(made.id, 'ben')).toEqual({ ok: false, reason: 'restricted' })
})

it('settles an unconfirmed link after a reload before it makes another, and leaves the first one as it is', async () => {
  let first = ''
  shareFetchIs(async (input, init) => {
    if (isMake(init)) {
      first = new URL(String(input)).pathname.split('/').at(-1)!
      await service.request(input, init)
    }
    return offline()
  })
  const lost = await makeTeamLink({ ...creation, title: 'Open orders' })
  expect(lost).toEqual({ ok: false, trouble: expect.stringContaining('couldn’t confirm whether the link was made') })
  const sent = vi.fn(offline)
  shareFetchIs(sent)
  const makeAgain = await reloaded(sent)
  expect((await makeAgain({ ...creation, audience: 'named' })).ok).toBe(false)
  expect(sent.mock.calls).toHaveLength(1)

  const { shareFetchIs: answersAfterReload } = await import('../io/share.ts')
  answersAfterReload(service.request)
  const told = await makeAgain({ ...creation, audience: 'named' })
  expect(told).toEqual({ ok: false, trouble: expect.stringContaining('An earlier try did make a link, “Open orders”') })
  const made = await makeAgain({ ...creation, title: 'Named orders', audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  expect(made.id).not.toBe(first)
  shareFetchIs(service.request)
  expect(await fetchTeamShare(made.id, 'ben')).toEqual({ ok: false, reason: 'restricted' })
  expect(await fetchTeamShare(first, 'ben')).toMatchObject({ value: { title: 'Open orders', version: 1 } })
})

it.each(['stopped', 'handed over'])('is not held up by an unconfirmed link that was %s meanwhile', async (what) => {
  let first = ''
  shareFetchIs(async (input, init) => {
    if (isMake(init)) {
      first = new URL(String(input)).pathname.split('/').at(-1)!
      await service.request(input, init)
    }
    return offline()
  })
  await makeTeamLink(creation)
  shareFetchIs(service.request)
  if (what === 'stopped') await endTeamShare(first, 'ana')
  else {
    await changeLinkAccess(first, { action: 'offer', email: 'ben@work.example' }, 'ana')
    await changeLinkAccess(first, { action: 'accept-ownership' }, 'ben')
  }
  const made = await makeTeamLink(creation)
  if (!made.ok) throw new Error(made.trouble)
  expect(made.id).not.toBe(first)
  expect((await fetchTeamShare(first, 'ana')).ok).toBe(what === 'handed over')
  expect(ownedRecordOf(first)).toBeNull()
})

it('leaves a link this page is still waiting for alone', async () => {
  let answer = () => {}
  const waiting = new Promise<void>((resolve) => { answer = resolve })
  let isFirst = true
  shareFetchIs(async (input, init) => {
    if (isMake(init) && isFirst) {
      isFirst = false
      await waiting
    }
    return service.request(input, init)
  })
  const one = makeTeamLink(creation)
  try {
    await vi.waitFor(() => expect(isFirst).toBe(false))
    expect(await makeTeamLink({ ...creation, audience: 'named' })).toEqual({
      ok: false, trouble: expect.stringContaining('already being made'),
    })
    expect((await makeTeamLink({ ...creation, diagramId: 'two' })).ok).toBe(true)
  } finally {
    answer()
    const made = await one
    expect(made.ok).toBe(true)
    if (made.ok) expect(originOf(creation.diagramId)).toEqual({ share: made.id, version: 1 })
  }
})

it('reserves a creation before waiting for refreshed sign-in, and releases it after refusal', async () => {
  let finishSignIn = (_token: string | null) => {}
  const pendingToken = new Promise<string | null>((resolve) => { finishSignIn = resolve })
  const idToken = vi.fn(async () => 'ana' as string | null).mockReturnValueOnce(pendingToken)
  firebaseAuthIs({ ...original, available: true, current: () => owner, idToken })
  const first = makeTeamLink(creation)
  try {
    expect(await makeTeamLink(creation)).toEqual({ ok: false, trouble: expect.stringContaining('already being made') })
    expect(idToken).toHaveBeenCalledOnce()
  } finally {
    finishSignIn(null)
    await first
  }
  expect((await makeTeamLink(creation)).ok).toBe(true)
})

it('gives up a link still being made when the page was reloaded, so it is not made later', async () => {
  let arrive = offline
  let answer = () => {}
  const waiting = new Promise<void>((resolve) => { answer = resolve })
  shareFetchIs(async (input, init) => {
    if (!isMake(init)) return service.request(input, init)
    arrive = () => service.request(input, init)
    await waiting
    return arrive()
  })
  const one = makeTeamLink(creation)
  await vi.waitFor(() => expect(arrive).not.toBe(offline))
  const made = await (await reloaded())({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  expect((await arrive()).status).toBe(403)
  expect(await fetchTeamShare(made.id, 'ben')).toEqual({ ok: false, reason: 'restricted' })
  // Where it was another tab and not a reload, that tab says so.
  answer()
  expect(await one).toEqual({ ok: false, trouble: expect.stringContaining('given up from another tab') })
})

it('asks for a new sign-in when that is what keeps an unconfirmed link from being settled', async () => {
  shareFetchIs(offline)
  await makeTeamLink(creation)
  shareFetchIs(async () => Response.json({ error: 'word' }, { status: 401 }))
  expect(await makeTeamLink(creation)).toEqual({ ok: false, trouble: expect.stringContaining('Sign in again') })
})

it('keeps a link that an earlier delivery of the same request had already made', async () => {
  shareFetchIs(async (input, init) => {
    // The network delivers the request twice, and only the second answer comes back.
    if (isMake(init)) await service.request(input, init)
    return service.request(input, init)
  })
  const made = await makeTeamLink(creation)
  if (!made.ok) throw new Error(made.trouble)
  expect(originOf(creation.diagramId)).toEqual({ share: made.id, version: 1 })
})

it('settles an unconfirmed link where the browser keeps nothing', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full') }, removeItem: () => {} })
  shareFetchIs(async (input, init) => {
    if (isMake(init)) await service.request(input, init)
    return offline()
  })
  expect((await makeTeamLink(creation)).ok).toBe(false)
  shareFetchIs(service.request)
  expect(await makeTeamLink({ ...creation, audience: 'named' })).toEqual({ ok: false, trouble: expect.stringContaining('An earlier try did make a link') })
})

it('asks for no version when the account changes while its token is on the way', async () => {
  let who = owner
  const sent = vi.fn(service.request)
  shareFetchIs(sent)
  firebaseAuthIs({ ...original, available: true, current: () => who, idToken: async () => { who = { ...owner, uid: 'ben' }; return 'ana' } })
  expect(await openVersionAt('abcdefghijklmnop', 1)).toBeNull()
  expect(sent).not.toHaveBeenCalled()
})

it('keeps a link whose answer was lost when the service still says it is there', async () => {
  shareFetchIs(async (input, init) => {
    const reply = await service.request(input, init)
    if (init?.method === 'PUT') throw new Error('offline')
    return reply
  })
  const made = await makeTeamLink({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  expect(originOf(creation.diagramId)).toEqual({ share: made.id, version: 1 })
  expect(await fetchTeamShare(made.id, 'ben')).toEqual({ ok: false, reason: 'restricted' })
})

it('recovers a first publish on version 1 even when the link has advanced', async () => {
  let id = ''
  shareFetchIs(async (input, init) => {
    if (!isMake(init)) return service.request(input, init)
    id = new URL(String(input)).pathname.split('/').at(-1)!
    expect((await service.request(input, init)).status).toBe(201)
    const update = new Request(input, init)
    const body = { ...await update.json(), audience: 'workspace', note: 'Newer changes' }
    update.headers.set('If-Match', '1')
    expect((await service.request(input, { ...init, headers: update.headers, body: JSON.stringify(body) })).status).toBe(200)
    return offline()
  })
  const made = await makeTeamLink(creation)
  shareFetchIs(service.request)
  expect(await fetchTeamShare(id, 'ana')).toMatchObject({ ok: true, value: { version: 2 } })
  expect(made).toMatchObject({ ok: true, id, version: 1 })
  expect(originOf(creation.diagramId)).toEqual({ share: id, version: 1 })
  expect(ownedRecordOf(id)).toMatchObject({ version: 1, diagramJson: creation.diagramJson })
})

it('saves and shows nothing when the account changes at any point while a version is being opened', async () => {
  const before = useDiagrams.getState().listing.length
  // Each round changes the account one check later, until a round opens the version before the change.
  for (let round = 1; round < 20; round++) {
    let checks = 0
    firebaseAuthIs({ ...original, available: true, current: () => ({ ...owner, uid: ++checks > round ? 'ben' : 'ana' }) })
    checks = 0
    const opened = await useDiagrams.getState().openTeamVersion('abcdefghijklmnop', 1, JSON.stringify(diagram))
    if (opened) {
      expect(round).toBe(3)
      return
    }
    expect(useDiagrams.getState().listing).toHaveLength(before)
  }
  throw new Error('The version never opened')
})

it('submits one reviewed batch to a restricted link and preserves the owner revision on invalid input', async () => {
  const made = await makeTeamLink({ ...creation, audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  const before = await fetchLinkAccess(made.id, 'ana')
  if (!before.ok) throw new Error('No owner access')
  const revision = before.value.revision
  const invalid = await changeLinkAccess(made.id, { action: 'add-readers', emails: ['ben@work.example', 'cat@elsewhere.example'] }, 'ana', revision)
  expect(invalid).toMatchObject({ ok: false, status: 400 })
  expect(await fetchLinkAccess(made.id, 'ana')).toEqual(before)
  const emails = Array.from({ length: 99 }, (_, i) => 'person' + i + '@work.example')
  emails.push('ben@work.example')
  const send = vi.fn(service.request)
  shareFetchIs(send)
  const batch = await changeLinkAccess(made.id, { action: 'add-readers', emails }, 'ana', revision)
  expect(send).toHaveBeenCalledOnce()
  if (!batch.ok || !batch.value?.owned) throw new Error('Missing batch result')
  expect(batch.value.owned.readers).toHaveLength(100)
  expect((await fetchTeamShare(made.id, 'ben')).ok).toBe(true)
  const html = renderToStaticMarkup(<LinkAccessOwner owned={batch.value.owned} busy={false} change={() => {}} />)
  expect(html).toContain('Find a reader')
  expect(html).toContain('100 of 100 readers')
})

it('labels legacy external grants as Viewer in link settings', () => {
  const html = renderToStaticMarkup(<LinkAccessOwner owned={{
    audience: 'named', readers: [{ email: 'outside@example.org', external: true, bound: true }], publishers: [], changes: [],
  }} busy={false} change={() => {}} />)
  expect(html).toMatch(/outside@example.org[^<]*External[^]*?Account linked<\/span><\/span><span class="share__note">Viewer<\/span>/)
  expect(html).not.toContain('Role for outside@example.org')
})
