import { endTeamShare } from '../io/ownedShares.ts'
import type { DependencyList, EffectCallback } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchTeamShare, shareFetchIs, shareServiceIs } from '../io/share.ts'
import { changeLinkAccess, fetchLinkAccess } from '../io/teamAccess.ts'
import { emptyModel } from '../model/defaults.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { usePublishOffer } from '../state/publishOffer.ts'
import { originOf, ownedRecordOf, setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { LinkAccessControl } from './LinkAccessControl.tsx'
import { askLinkAccess } from './linkAccessRequest.ts'
import { publishTeamUpdate } from './shareFlows.ts'
import type { LinkAccessState } from './useLinkAccess.ts'
import { useLinkAccess } from './useLinkAccess.ts'

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial),
    useRef: (initial: unknown) => active ? active.slot(() => ({ current: initial })) : react.useRef(initial),
    useEffect: (effect: EffectCallback, deps?: DependencyList) => {
      if (active) active.effect(effect, deps)
      else react.useEffect(effect, deps)
    },
  }
})

const ID = 'abcdefghijklmnop'
const DOMAIN = 'acme.example'
const DIAGRAM = 'open-copy'
const ORIGINAL = firebaseAuth()
const MODEL = { ...emptyModel(), nodes: [{ id: 'core', name: 'Orders', type: 'service', props: {} }] }
const EDIT = { ...MODEL, nodes: MODEL.nodes.map((node) => ({ ...node, name: 'Orders and returns' })) }
const BASE = { title: 'Orders', days: 365 as const, note: '', summary: '', lastSeen: null, diagram: MODEL }
const TEAM = { until: '', url: 'https://app.example/#s=' + ID, version: 1, publishing: false, conflict: false, note: '', summary: null }

let slots: ReturnType<typeof hookSlots>
let state: LinkAccessState

function Example({ tell }: { tell: (access: LinkAccessState) => void }) {
  const access = useLinkAccess(ID)
  const publish = usePublishOffer(DIAGRAM)
  tell(access)
  return <>{publish && <button type="button">Publish</button>}<LinkAccessControl key={access.uid} state={access} /></>
}

function drawExample() {
  active = slots
  try {
    return Example({ tell: (access) => { state = access } })
  } finally {
    active = undefined
  }
}

function draw() {
  slots.reset()
  const Harness = drawExample
  const html = renderToStaticMarkup(<Harness />)
  slots.commit()
  return html
}

const see = (text: string) => vi.waitFor(() => expect(draw()).toContain(text))
const hide = (text: string) => vi.waitFor(() => expect(draw()).not.toContain(text))
let service: ReturnType<typeof fakeTeamService>
let signedIn: SignedIn | null
const listeners = new Set<(who: SignedIn | null) => void>()

function signIn(uid: string | null) {
  signedIn = uid === null ? null : { uid, hd: DOMAIN, email: `${uid}@${DOMAIN}` }
  for (const listen of listeners) listen(signedIn)
}

const teamHead = async () => {
  const result = await fetchTeamShare(ID, 'ana')
  return result.ok ? result.value : null
}
const publish = async (version: number) => {
  const say = vi.fn()
  await publishTeamUpdate({ id: ID, diagramId: DIAGRAM, title: '', note: 'Edited here', team: { ...TEAM, version } }, say)
  return say.mock.lastCall
}

beforeEach(async () => {
  slots = hookSlots()
  listeners.clear()
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  })
  vi.spyOn(useDiagrams, 'getState').mockReturnValue({ ...useDiagrams.getState(), id: DIAGRAM, toTeamJson: () => JSON.stringify(EDIT) })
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
  expect((await sendTeamShare(ID, BASE, 'ana')).ok).toBe(true)
  setOrigin(DIAGRAM, { share: ID, version: 1 })
  setTeamLinkRecord(ID, { version: 1, summary: '', note: '', diagramJson: JSON.stringify(MODEL), publishedAt: new Date().toISOString(), title: BASE.title, days: BASE.days, publisherUid: 'ana' })
})

afterEach(() => {
  slots.dispose()
  listeners.clear()
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('invites, accepts, publishes local edits from the open copy, then removes the publisher', async () => {
  draw()
  await see('Accepted publishers can publish updates')
  expect(draw()).toContain('directory listing, channels, lifetime and access, or stop the link')
  state.change({ action: 'invite', email: 'ben@acme.example' })
  await see('· Invited')
  expect(draw()).toContain('Invited · ben@acme.example · ana@acme.example')
  expect(draw()).toContain('<time dateTime=')
  expect(await fetchLinkAccess(ID, 'cam')).toEqual({ ok: true, value: { part: 'reader', audience: 'workspace', revision: expect.any(String) } })

  signIn('ben')
  expect(draw()).not.toContain('ana@acme.example')
  await see('ana@acme.example invited you')
  expect(draw()).not.toContain('Recent access changes')
  expect(draw()).not.toContain('>Publish</button>')

  state.change({ action: 'accept-invitation' })
  await see('You can publish updates')
  expect(draw()).toContain('>Publish</button>')
  expect(ownedRecordOf(ID)).toMatchObject({ version: 1, publisherUid: 'ben', diagramJson: JSON.stringify(MODEL) })
  expect((await publish(1))?.[0]).toMatchObject({ version: 2, conflict: false })
  const published = await teamHead()
  expect(published).toMatchObject({ title: BASE.title, version: 2, diagram: EDIT })
  expect(Math.round((Date.parse(published!.expiresAt) - Date.parse(ownedRecordOf(ID)!.publishedAt)) / 86_400_000)).toBe(BASE.days)

  signIn('ana')
  await see('· Accepted')
  state.change({ action: 'remove', email: 'ben@acme.example' })
  await see('Removed publishing access · ben@acme.example · ana@acme.example')
  signIn('ben')
  await hide('Link access')
  expect(draw()).toContain('>Publish</button>')
  expect((await publish(2))?.[1]).toContain('You can no longer publish')
  expect(draw()).not.toContain('>Publish</button>')
  expect(ownedRecordOf(ID)).toBeNull()
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 2 })
  expect(useDiagrams.getState().toTeamJson()).toBe(JSON.stringify(EDIT))
  expect(await teamHead()).toMatchObject({ version: 2 })
})

it('keeps the copy’s older version when accepting, so publishing reports the conflict', async () => {
  expect((await sendTeamShare(ID, { ...BASE, lastSeen: 1, diagram: EDIT }, 'ana')).ok).toBe(true)
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  signIn('ben')
  draw()
  await see('Accept invitation')
  state.change({ action: 'accept-invitation' })
  await see('>Publish</button>')
  expect(ownedRecordOf(ID)).toMatchObject({ version: 1, diagramJson: JSON.stringify(MODEL) })
  expect((await publish(1))?.[0]).toMatchObject({ conflict: true, version: 1 })
  expect(await teamHead()).toMatchObject({ version: 2, diagram: EDIT })
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 1 })
})

it('makes an offer, withdraws it, handles a decline, and hands a live link over', async () => {
  draw()
  await see('New owner’s email')
  expect(await fetchLinkAccess(ID, 'ben')).toEqual({ ok: true, value: { part: 'reader', audience: 'workspace', revision: expect.any(String) } })
  state.change({ action: 'offer', email: 'ben@acme.example' })
  await see('Offered to ben@acme.example')
  state.change({ action: 'withdraw' })
  await see('Withdrew an offer')
  expect(draw()).not.toContain('Offered to ben@acme.example')

  state.change({ action: 'offer', email: 'ben@acme.example' })
  await see('Offered to ben@acme.example')
  signIn('ben')
  await see('ana@acme.example offered you ownership')
  state.change({ action: 'decline-ownership' })
  await hide('Link access')

  signIn('ana')
  await see('Declined ownership · ben@acme.example')
  state.change({ action: 'offer', email: 'ben@acme.example' })
  await see('Offered to ben@acme.example')
  signIn('ben')
  await see('Accept ownership')
  state.change({ action: 'accept-ownership' })
  await see('Accepted publishers can publish updates')
  expect(draw()).toContain('Accepted ownership · ben@acme.example')
  expect(draw()).toContain('>Publish</button>')
  expect(ownedRecordOf(ID)).toMatchObject({ publisherUid: 'ben', version: 1 })
  expect((await publish(1))?.[0]).toMatchObject({ version: 2, conflict: false })
  signIn('ana')
  await hide('Link access')
  expect(draw()).toContain('>Publish</button>')
  expect((await publish(1))?.[1]).toContain('You can no longer publish')
  expect(draw()).not.toContain('>Publish</button>')
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 2 })
})

it('can decline an invitation or leave publishing, and keeps the diagram and origin', async () => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  signIn('ben')
  draw()
  await see('Decline invitation')
  state.change({ action: 'decline-invitation' })
  await hide('Link access')
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  signIn('cam')
  signIn('ben')
  await see('Accept invitation')
  state.change({ action: 'accept-invitation' })
  await see('Leave publishing…')
  state.change({ action: 'leave' })
  await hide('Link access')
  expect(draw()).not.toContain('>Publish</button>')
  expect(originOf(DIAGRAM)).toEqual({ share: ID, version: 1 })
})

it('shows the owner a history that includes changes of who may read the link', async () => {
  const changes = [
    { action: 'add-reader', email: 'ben@acme.example' },
    { action: 'set-audience', audience: 'named' },
    { action: 'set-audience', audience: 'workspace' },
    { action: 'remove-reader', email: 'ben@acme.example' },
  ] as const
  for (const change of changes) expect(await changeLinkAccess(ID, change, 'ana')).toMatchObject({ ok: true })
  draw()
  await see('Recent access changes')
  const html = draw()
  expect(html).toContain('Added a reader · ben@acme.example · ana@acme.example')
  expect(html).toContain('Limited the link to named people · ana@acme.example')
  expect(html).toContain('Opened the link to the Workspace · ana@acme.example')
  expect(html).toContain('Removed a reader · ben@acme.example · ana@acme.example')
})

it('takes Publish away when the owner has stopped the link, and keeps the edited copy', async () => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  signIn('ben')
  draw()
  await see('Accept invitation')
  state.change({ action: 'accept-invitation' })
  await see('>Publish</button>')
  expect((await endTeamShare(ID, 'ana')).ok).toBe(true)

  const [team, trouble] = (await publish(1))!
  expect(team).toMatchObject({ publishing: false, accessLost: true })
  expect(trouble).toContain('no longer works')
  expect(await teamHead()).toBeNull()
  expect(draw()).not.toContain('>Publish</button>')
  expect(ownedRecordOf(ID)).toBeNull()
  expect(useDiagrams.getState().toTeamJson()).toBe(JSON.stringify(EDIT))
})

it('takes Publish and an open offer away when leaving ends the right to read', async () => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'accept-invitation' }, 'ben')
  await changeLinkAccess(ID, { action: 'offer', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  signIn('ben')
  draw()
  await see('Accept ownership')
  expect(draw()).toContain('>Publish</button>')
  state.change({ action: 'leave' })
  await see('You left this link')
  const html = draw()
  expect(html).not.toContain('Could not check')
  expect(html).not.toContain('Accept ownership')
  expect(html).not.toContain('Leave publishing')
  expect(html).not.toContain('>Publish</button>')
  expect(ownedRecordOf(ID)).toBeNull()
})

it('takes Publish away once the account may no longer read the link', async () => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'accept-invitation' }, 'ben')
  signIn('ben')
  draw()
  await see('>Publish</button>')
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  await changeLinkAccess(ID, { action: 'remove', email: 'ben@acme.example' }, 'ana')
  expect((await publish(1))?.[0]).toMatchObject({ accessLost: true })
  expect(draw()).not.toContain('>Publish</button>')
  state.retry()
  await see('Ask the owner to add you as a reader')
  expect(draw()).not.toContain('Leave publishing')
})

it('ignores an older access read after access is denied', async () => {
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  signIn('ben')
  await see('ana@acme.example invited you')
  const held = promiseGate()
  const reading = promiseGate()
  const delivered = promiseGate()
  const read = vi.fn(service.request)
  shareFetchIs(read.mockImplementationOnce(async (input, init) => {
    const reply = await service.request(input, init)
    reading.resolve()
    await held.promise
    delivered.resolve()
    return reply
  }).mockRejectedValueOnce(new Error('offline')))
  state.retry()
  await reading.promise
  try {
    state.retry('access-lost')
    await see('Could not check access with the share service')
    expect(state.denied).toBe(true)
  } finally {
    held.resolve()
  }
  await delivered.promise
  await new Promise((done) => setTimeout(done, 0))
  expect(draw()).not.toContain('ana@acme.example')
  expect(state.denied).toBe(true)
  expect(state.access).toBeNull()
})

const actionOf = (init?: RequestInit): string | undefined => {
  if (init?.method !== 'POST') return undefined
  const asked = JSON.parse(String(init.body)) as { action?: string; change?: { action: string } }
  return asked.change?.action ?? asked.action
}

it.each(['completion', 'settlement'] as const)('does not let an earlier %s clear a newer pending access change', async (late) => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  const before = await fetchLinkAccess(ID, 'ana')
  if (!before.ok) throw new Error(before.reason)
  const firstAnswer = promiseGate()
  const firstArrived = promiseGate()
  const staleReadAnswer = promiseGate()
  const staleReadArrived = promiseGate()
  const widerAnswer = promiseGate()
  const widerArrived = promiseGate()
  let landWider = async () => new Response(null, { status: 500 })
  let settles = 0
  shareFetchIs(async (input, init) => {
    const action = actionOf(init)
    if (action === 'set-audience') {
      landWider = () => service.request(input, init)
      widerArrived.resolve()
      await widerAnswer.promise
      throw new Error('offline')
    }
    const response = await service.request(input, init)
    if (action === 'add-reader') {
      firstArrived.resolve()
      await firstAnswer.promise
    }
    if (action === 'settle' && ++settles === 1 && late === 'settlement') {
      staleReadArrived.resolve()
      await staleReadAnswer.promise
    }
    return response
  })
  const nothing = () => {}
  const read = () => askLinkAccess(ID, 'ana', undefined, null, () => true, nothing)
  let current = true
  const oldChange = askLinkAccess(ID, 'ana', { action: 'add-reader', email: 'cam@acme.example' }, before.value, () => current, nothing)
  await firstArrived.promise
  current = false
  const staleRead = late === 'settlement' ? read() : null
  if (staleRead) await staleReadArrived.promise
  const reopened = await read()
  const shown = reopened?.answer.access ?? null
  const wider = askLinkAccess(ID, 'ana', { action: 'set-audience', audience: 'workspace' }, shown, () => true, nothing)
  await widerArrived.promise
  try {
    firstAnswer.resolve()
    await oldChange
    staleReadAnswer.resolve()
    if (staleRead) expect((await staleRead)?.answer.access ?? null).toBeNull()
    widerAnswer.resolve()
    const outcome = await wider
    expect(outcome?.answer.access?.owned?.audience).toBe('named')
    expect((await landWider()).status).toBe(409)
  } finally {
    firstAnswer.resolve()
    staleReadAnswer.resolve()
    widerAnswer.resolve()
    await Promise.all([oldChange, staleRead, wider])
  }
})

/** Sends requests on, but loses the answer to each change after the service has made it. `after` runs once a change is made. */
const loseAnswers = (after: () => void = () => {}) => shareFetchIs(async (input, init) => {
  const reply = await service.request(input, init)
  if (init?.method !== 'POST' || actionOf(init) === 'settle') return reply
  after()
  throw new Error('offline')
})

it.each([
  [{ action: 'set-audience', audience: 'workspace' }, 'Everyone in your Workspace can open this link'],
  [{ action: 'add-reader', email: 'ben@acme.example' }, 'Remove reader ben@acme.example'],
] as const)('shows what the service holds when the answer to %o is lost', async (asked, seen) => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  draw()
  await see('Open to Workspace…')
  loseAnswers()
  state.change(asked)
  await see(seen)
  expect(draw()).not.toContain('Try again')
})

it('claims nothing about access while a change cannot be confirmed', async () => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  draw()
  await see('Open to Workspace…')
  loseAnswers(() => shareFetchIs(async () => { throw new Error('offline') }))
  state.change({ action: 'set-audience', audience: 'workspace' })
  await see('we can’t show who has access')
  expect(draw()).not.toMatch(/named readers can open|No readers named/)
  shareFetchIs(service.request)
  state.retry()
  await see('Everyone in your Workspace can open this link')
})

it('hides the owner’s lists from an earlier owner as soon as a change is refused', async () => {
  await changeLinkAccess(ID, { action: 'add-reader', email: 'cam@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'offer', email: 'ben@acme.example' }, 'ana')
  draw()
  await see('Remove reader cam@acme.example')
  await changeLinkAccess(ID, { action: 'accept-ownership' }, 'ben')
  state.change({ action: 'remove-reader', email: 'cam@acme.example' })
  await see('Access to this link changed in the meantime')
  expect(draw()).not.toMatch(/acme.example|Recent access changes|Limit to named people/)
  expect(await fetchLinkAccess(ID, 'ben')).toMatchObject({ value: { owned: { readers: expect.arrayContaining([expect.objectContaining({ email: 'cam@acme.example' })]) } } })
})

it.each(['invite', 'offer'] as const)('sends no %s to someone who cannot open the link when it was restricted elsewhere', async (action) => {
  draw()
  await see('Everyone in your Workspace')
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  state.change({ action, email: 'ben@acme.example' })
  await see('nothing was changed now. Check it, then try again.')
  expect(await fetchLinkAccess(ID, 'ana')).toMatchObject({ value: { owned: { readers: [], publishers: [] } } })
  expect(state.access?.owned).toMatchObject({ audience: 'named' })
  expect(state.access?.owned?.offeredTo).toBeUndefined()
  state.change({ action, email: 'ben@acme.example' })
  await see(action === 'invite' ? '· Invited' : 'Offered to ben')
  expect(await fetchLinkAccess(ID, 'ben')).toMatchObject({ ok: true })
})

it('makes no change that arrives after its answer was given up, and says so', async () => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  draw()
  await see('Open to Workspace…')
  let arrive = async (): Promise<Response> => { throw new Error('nothing was sent') }
  shareFetchIs(async (input, init) => {
    if (actionOf(init) !== 'set-audience') return service.request(input, init)
    arrive = () => service.request(input, init)
    throw new Error('timed out')
  })
  state.change({ action: 'set-audience', audience: 'workspace' })
  await see('We didn’t get an answer to that change')
  expect(state.access?.owned?.audience).toBe('named')
  expect((await arrive()).status).toBe(409)
  expect(await fetchTeamShare(ID, 'cam')).toEqual({ ok: false, reason: 'restricted' })
  // The next change stands on what the service said last.
  shareFetchIs(service.request)
  state.change({ action: 'add-reader', email: 'ben@acme.example' })
  await see('Remove reader ben@acme.example')
})

it('claims nothing until a change is settled, also on a later look at the link', async () => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  draw()
  await see('Open to Workspace…')
  let arrive = async (): Promise<Response> => { throw new Error('nothing was sent') }
  shareFetchIs(async (input, init) => {
    if (actionOf(init) === 'set-audience') arrive = () => service.request(input, init)
    // Reads get through, so a read alone would show access that the change can still undo.
    if (init?.method === 'POST') throw new Error('timed out')
    return service.request(input, init)
  })
  state.change({ action: 'set-audience', audience: 'workspace' })
  await see('we can’t show who has access')
  expect(draw()).not.toContain('Open to Workspace…')
  signIn('cam')
  signIn('ana')
  await see('we can’t show who has access')
  shareFetchIs(service.request)
  state.retry()
  await see('Open to Workspace…')
  expect((await arrive()).status).toBe(409)
})

it.each([['restricted by a refusal', 403, 'word'], ['limited', 429, 'often']])('hides an earlier owner’s lists while a change that was %s is looked into', async (_what, status, error) => {
  await changeLinkAccess(ID, { action: 'add-reader', email: 'cam@acme.example' }, 'ana')
  await changeLinkAccess(ID, { action: 'offer', email: 'ben@acme.example' }, 'ana')
  draw()
  await see('Remove reader cam@acme.example')
  await changeLinkAccess(ID, { action: 'accept-ownership' }, 'ben')
  let release = () => {}
  const slow = new Promise<void>((resolve) => { release = resolve })
  shareFetchIs(async (input, init) => {
    if (init?.method === 'POST') return Response.json({ error }, { status })
    await slow
    return service.request(input, init)
  })
  state.change({ action: 'remove-reader', email: 'cam@acme.example' })
  await see('Checking link access…')
  await hide('cam@acme.example')
  expect(draw()).not.toMatch(/acme.example|Recent access changes|Limit to named people/)
  release()
  await see(status === 429 ? 'Too many changes' : 'You can’t make that change')
  expect(draw()).not.toMatch(/acme.example|Recent access changes|Limit to named people/)
})

it('shows access but changes nothing on a service from before revisions', async () => {
  const changes = vi.fn()
  shareFetchIs(async (input, init) => {
    if (init?.method === 'POST') changes()
    const { revision: _revision, ...told } = await (await service.request(input, init)).json() as { revision: string }
    return Response.json(told)
  })
  draw()
  await see('Everyone in your Workspace')
  state.change({ action: 'set-audience', audience: 'named' })
  await see('share service is being updated')
  expect(draw()).toContain('Everyone in your Workspace')
  expect(changes).not.toHaveBeenCalled()
})

it('says who has access, not that nothing happened, when an unanswered offer was accepted', async () => {
  draw()
  await see('New owner’s email')
  shareFetchIs(async (input, init) => {
    const reply = await service.request(input, init)
    if (actionOf(init) !== 'offer') return reply
    shareFetchIs(service.request)
    await changeLinkAccess(ID, { action: 'accept-ownership' }, 'ben')
    throw new Error('offline')
  })
  state.change({ action: 'offer', email: 'ben@acme.example' })
  await see('We didn’t get an answer to that change. This is who has access now.')
  expect(state.access?.part).toBe('reader')
  expect(draw()).not.toContain('New owner’s email')
})

it.each(['settling', 'a change'])('claims nothing when a service from before revisions cannot read %s', async (what) => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  for (const email of ['cam@acme.example', 'ben@acme.example']) await changeLinkAccess(ID, { action: 'add-reader', email }, 'ana')
  await changeLinkAccess(ID, { action: 'offer', email: 'ben@acme.example' }, 'ana')
  draw()
  await see('Remove reader cam@acme.example')
  expect(await changeLinkAccess(ID, { action: 'accept-ownership' }, 'ben')).toMatchObject({ value: { part: 'owner' } })
  shareFetchIs(async (input, init) => {
    if (init?.method === 'POST') {
      if (what === 'settling' && actionOf(init) !== 'settle') throw new Error('timed out')
      return Response.json({ error: 'word' }, { status: 400 })
    }
    const { revision: _revision, ...told } = await (await service.request(input, init)).json() as { revision: string }
    return Response.json(told)
  })
  state.change({ action: 'remove-reader', email: 'cam@acme.example' })
  await see(what === 'settling' ? 'we can’t show who has access' : 'share service is being updated')
  expect(draw()).not.toMatch(/acme.example|Recent access changes|Limit to named people/)
  if (what === 'settling') {
    state.retry()
    await see('we can’t show who has access')
  }
  shareFetchIs(service.request)
  state.retry()
  await hide('being updated')
  expect(draw()).not.toMatch(/cam@acme.example|Recent access changes/)
})

it('says nothing of access it could not confirm when the service cannot be reached', async () => {
  draw()
  await see('New owner’s email')
  shareFetchIs(async () => { throw new Error('offline') })
  state.change({ action: 'invite', email: 'ben@acme.example' })
  await see('Try again')
  expect(draw()).not.toContain('You’re the only person')
  state.retry()
  await see('Try again')
  shareFetchIs(service.request)
  state.retry()
  await see('You’re the only person')
  expect(draw()).not.toContain('Try again')
})

it('drops a late owner answer after sign-out, account change, and unmount', async () => {
  let send = () => {}
  const asked = vi.fn<typeof fetch>(async (input, init) => {
    if (new Headers(init?.headers).get('Authorization') === 'Bearer ana') {
      await new Promise<void>((resolve) => { send = resolve })
    }
    return service.request(input, init)
  })
  shareFetchIs(asked)
  draw()
  await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1))
  signIn(null)
  expect(draw()).toBe('')
  send()
  await hide('New owner’s email')

  signIn('ana')
  await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(2))
  signIn('cam')
  send()
  await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(3))
  expect(draw()).not.toContain('New owner’s email')

  shareFetchIs(service.request)
  await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')
  const received = vi.fn()
  shareFetchIs(async (input, init) => {
    if (init?.method === 'POST') {
      await new Promise<void>((resolve) => { send = resolve; received() })
    }
    return service.request(input, init)
  })
  signIn('ben')
  await see('Accept invitation')
  state.change({ action: 'accept-invitation' })
  await vi.waitFor(() => expect(received).toHaveBeenCalledOnce())
  slots.dispose()
  send()
  await vi.waitFor(async () => expect(await fetchLinkAccess(ID, 'ben')).toMatchObject({ value: { part: 'publisher' } }))
  expect(ownedRecordOf(ID)).toBeNull()
})

it('keeps named readers through both switches, reports opens and denies a forwarded link without disclosing names', async () => {
  draw()
  await see('Everyone in your Workspace')
  state.change({ action: 'add-reader', email: 'ben@acme.example' })
  await see('Account not linked yet')
  state.change({ action: 'set-audience', audience: 'named' })
  await see('Limited the link to named people')
  expect(draw()).toContain('You can’t take back earlier downloads')
  expect(await fetchTeamShare(ID, 'cam')).toEqual({ ok: false, reason: 'restricted' })
  signIn('cam')
  await see('Ask the owner')
  expect(draw()).not.toMatch(/Orders|acme.example|Publishers|Recent access/)
  expect(originOf(DIAGRAM)?.share).toBe(ID)
  expect(useDiagrams.getState().toTeamJson()).toBe(JSON.stringify(EDIT))
  signIn('ben')
  await see('Only the owner, accepted publishers and named readers')
  expect(draw()).not.toContain('acme.example')
  signIn('ana')
  await see('· Account linked')
  state.change({ action: 'set-audience', audience: 'workspace' })
  await see('Opened the link to the Workspace')
  expect(draw()).toContain('Remove reader ben@acme.example')
  expect((await fetchTeamShare(ID, 'cam')).ok).toBe(true)
  state.change({ action: 'set-audience', audience: 'named' })
  await see('Open to Workspace…')
  state.change({ action: 'remove-reader', email: 'ben@acme.example' })
  await see('Removed a reader')
  expect(await fetchTeamShare(ID, 'ben')).toEqual({ ok: false, reason: 'restricted' })
})

it.each(['invite', 'offer'] as const)('names a reader in the same request as an %s to someone who cannot open the link', async (action) => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  draw()
  await see('Open to Workspace…')
  const changes: (string | undefined)[] = []
  shareFetchIs(async (input, init) => {
    if (init?.method === 'POST') changes.push(actionOf(init))
    return service.request(input, init)
  })
  state.change({ action, email: 'ben@acme.example' })
  await see(action === 'invite' ? '· Invited' : 'Offered to ben')
  expect(changes).toEqual([action])
  expect(state.access?.owned?.readers).toEqual([{ email: 'ben@acme.example', bound: false, role: 'viewer' }])
  signIn('ben')
  await see(action === 'invite' ? 'Accept invitation' : 'Accept ownership')
  state.change({ action: action === 'invite' ? 'accept-invitation' : 'accept-ownership' })
  await see(action === 'invite' ? 'You can publish updates' : 'Remove reader ana@acme.example')
  if (action === 'invite') {
    await changeLinkAccess(ID, { action: 'remove-reader', email: 'ben@acme.example' }, 'ana')
    signIn('cam')
    signIn('ben')
    await see('You can publish updates')
    state.change({ action: 'leave' })
    await see('You left this link')
    expect(ownedRecordOf(ID)).toBeNull()
    expect(draw()).not.toContain('acme.example')
  } else {
    expect(state.access?.owned?.audience).toBe('named')
    expect(await fetchLinkAccess(ID, 'ana')).toEqual({ ok: true, value: { part: 'reader', audience: 'named', revision: expect.any(String) } })
  }
})

it.each(['account', 'diagram', 'sign-out'])('shows no answer to an offer after a change of %s', async (what) => {
  await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')
  draw()
  await see('Open to Workspace…')
  let release = () => {}
  let started = () => {}
  const pending = new Promise<void>((resolve) => { release = resolve })
  const received = new Promise<void>((resolve) => { started = resolve })
  shareFetchIs(async (input, init) => {
    const response = await service.request(input, init)
    if (init?.method === 'POST') {
      started()
      await pending
    }
    return response
  })
  state.change({ action: 'offer', email: 'ben@acme.example' })
  await received
  expect(draw()).not.toContain('ben@acme.example')
  if (what === 'diagram') vi.mocked(useDiagrams.getState).mockReturnValue({ ...useDiagrams.getState(), id: 'elsewhere' })
  else signIn(what === 'account' ? 'cam' : null)
  release()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  expect(draw()).not.toContain('ben@acme.example')
})

it('previews addresses in Share only for the owner of a named link', async () => {
  const share = () => renderToStaticMarkup(
    <LinkAccessControl state={state} onManage={vi.fn()} readerEmails="ben@acme.example, cam@acme.example" />,
  )
  await see('Named readers')
  expect(share()).not.toContain('ben@acme.example')
  state.change({ action: 'set-audience', audience: 'named' })
  await see('Open to Workspace')
  expect(share()).toContain('Add 2 viewers')
  expect(share()).toContain('Confirm who will gain access')
  expect(share()).toContain('No email is sent')
  expect(state.access?.owned?.readers).toEqual([])
  state.change({ action: 'add-readers', emails: ['ben@acme.example', 'cam@acme.example'] })
  await see('2 of 100 readers')
  signIn('ben')
  await vi.waitFor(() => {
    draw()
    expect(state.access?.part).toBe('reader')
  })
  expect(share()).not.toContain('cam@acme.example')
})

const shareOf = () => renderToStaticMarkup(<LinkAccessControl state={state} onManage={vi.fn()} />)

it('lists the current named readers for the owner in Share, and for nobody else', async () => {
  expect((await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')).ok).toBe(true)
  for (const uid of ['ben', 'cam']) expect((await changeLinkAccess(ID, { action: 'add-reader', email: `${uid}@acme.example` }, 'ana')).ok).toBe(true)
  draw()
  await see('Remove reader ben@acme.example')
  expect(shareOf()).toMatch(/Named readers<\/h4>[\s\S]*ben@acme\.example[\s\S]*cam@acme\.example/)
  // Taking a reader off stays in Link settings: Share only says who is on the link.
  expect(shareOf()).not.toContain('Remove reader')
  signIn('ben')
  await vi.waitFor(() => {
    draw()
    expect(state.access?.part).toBe('reader')
  })
  expect(shareOf()).not.toMatch(/Named readers|cam@acme\.example|Find a person|Add members as readers/)
})

it('keeps the list in Share short, and says how many more stand in Link settings', async () => {
  expect((await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')).ok).toBe(true)
  for (let at = 0; at < 9; at++) expect((await changeLinkAccess(ID, { action: 'add-reader', email: `p${at}@acme.example` }, 'ana')).ok).toBe(true)
  draw()
  await see('Remove reader p8@acme.example')
  const html = shareOf()
  expect(html).toContain('p0@acme.example')
  expect(html).toContain('p7@acme.example')
  expect(html).not.toContain('p8@acme.example')
  expect(html).toContain('and 1 more in Link settings')
  expect(html).toContain('aria-label="Find a person"')
})

it('says in Share when a named link has no readers yet, and lists none while the link is open to the Workspace', async () => {
  expect((await changeLinkAccess(ID, { action: 'add-reader', email: 'ben@acme.example' }, 'ana')).ok).toBe(true)
  draw()
  await see('Remove reader ben@acme.example')
  expect(shareOf()).not.toContain('Named readers')
  expect((await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')).ok).toBe(true)
  state.retry()
  await vi.waitFor(() => {
    draw()
    expect(shareOf()).toContain('ben@acme.example')
  })
  expect((await changeLinkAccess(ID, { action: 'remove-reader', email: 'ben@acme.example' }, 'ana')).ok).toBe(true)
  state.retry()
  await vi.waitFor(() => {
    draw()
    expect(shareOf()).toContain('No readers named yet')
  })
  expect(shareOf()).not.toContain('ben@acme.example')
})

it('shows pending and accepted publishers to owners only, and keeps review assignment separate', async () => {
  expect((await changeLinkAccess(ID, { action: 'set-audience', audience: 'named' }, 'ana')).ok).toBe(true)
  expect((await changeLinkAccess(ID, { action: 'add-reader', email: 'ben@acme.example' }, 'ana')).ok).toBe(true)
  expect((await changeLinkAccess(ID, { action: 'add-reader', email: 'cam@acme.example' }, 'ana')).ok).toBe(true)
  expect((await changeLinkAccess(ID, { action: 'invite', email: 'ben@acme.example' }, 'ana')).ok).toBe(true)
  expect((await changeLinkAccess(ID, { action: 'accept-invitation' }, 'ben')).ok).toBe(true)
  expect((await changeLinkAccess(ID, { action: 'invite', email: 'cam@acme.example' }, 'ana')).ok).toBe(true)
  draw()
  await see('Remove publisher ben@acme.example')
  expect(draw()).toContain('Cancel invite for cam@acme.example')
  expect(draw()).toContain('<option value="viewer" selected="">Viewer</option>')
  expect(draw()).toContain('<option value="commenter">Commenter</option>')
  expect(draw()).toContain('<option value="publisher">Publisher</option>')
  const ownerHtml = shareOf()
  expect(ownerHtml).toMatch(/Publishers<\/h4>[\s\S]*ben@acme\.example[\s\S]*Accepted/)
  expect(ownerHtml).toMatch(/Publishers<\/h4>[\s\S]*cam@acme\.example[\s\S]*Invited/)
  expect(ownerHtml).toContain('Review assignment is separate from publishing rights.')
  expect(ownerHtml).toContain('aria-label="Find a person"')
  signIn('ben')
  await vi.waitFor(() => {
    draw()
    expect(state.access?.part).toBe('publisher')
  })
  const pubHtml = shareOf()
  expect(pubHtml).not.toMatch(/Publishers|cam@acme\.example|Find a person|Add members as readers/)
})
