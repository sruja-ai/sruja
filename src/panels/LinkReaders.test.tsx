import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { fetchTeamShare, sendTeamShare, shareFetchIs, shareServiceIs } from '../io/share.ts'
import { changeLinkAccess, fetchLinkAccess } from '../io/teamAccess.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { originOf, teamLinkRecordOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { emptyModel } from '../model/defaults.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { LinkAccessOwner } from './LinkAccessOwner.tsx'
import { makeTeamLink } from './makeTeamLink.ts'
import { needsReader } from './linkAccessRequest.ts'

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
  expect(await sendTeamShare(made.id, { ...creation, diagram, audience: 'workspace', note: '', summary: '', lastSeen: 1 }, 'ana')).toMatchObject({ ok: true })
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
  expect(await fetchLinkAccess(made.id, 'ben')).toEqual({ ok: true, value: { part: 'publisher', audience: 'named' } })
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
  expect(owned.readers).toEqual([{ email, bound: true }, { email, bound: true }])
  const html = renderToStaticMarkup(<LinkAccessOwner owned={owned} busy={false} change={() => {}} />)
  expect(html).toContain('Removing this address removes both readers')
  expect(html.match(/aria-label="Remove both readers/g)).toHaveLength(1)
  expect(html.match(/· Opened</g)).toHaveLength(2)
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

it('finishes the same link when an answer is lost, for the people chosen on the next try', async () => {
  const offline = async () => { throw new Error('offline') }
  const links = new Set<string>()
  const note = (input: RequestInfo | URL, init?: RequestInit) => { if (init?.method === 'PUT') links.add(new Request(input).url) }
  shareFetchIs(async (input, init) => {
    const reply = await service.request(input, init)
    if (init?.method === 'PUT') {
      note(input, init)
      shareFetchIs(offline)
      return offline()
    }
    return reply
  })
  const lost = await makeTeamLink({ ...creation, audience: 'workspace' })
  expect(lost).toEqual({ ok: false, trouble: expect.stringContaining('couldn’t confirm whether the link was made') })
  // Still unreachable: the earlier link cannot be checked, so nothing else is made.
  expect((await makeTeamLink({ ...creation, audience: 'named' })).ok).toBe(false)

  shareFetchIs(async (input, init) => {
    note(input, init)
    return service.request(input, init)
  })
  const made = await makeTeamLink({ ...creation, title: 'Named orders', audience: 'named' })
  if (!made.ok) throw new Error(made.trouble)
  expect(made.version).toBe(2)
  expect(await fetchTeamShare(made.id, 'ben')).toEqual({ ok: false, reason: 'restricted' })
  expect(await fetchTeamShare(made.id, 'ana')).toMatchObject({ value: { title: 'Named orders', version: 2 } })
  expect([...links]).toEqual([`https://share.example/s/${made.id}`])
  // A later link is a new one.
  const next = await makeTeamLink({ ...creation, diagramId: 'two' })
  expect(next.ok && next.id !== made.id).toBe(true)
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
