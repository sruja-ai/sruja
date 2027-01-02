import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { FeedbackRequest, FeedbackThread } from '../io/linkFeedback.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { fetchLinkFeedback } from '../io/teamFeedback.ts'
import { emptyModel } from '../model/defaults.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { followNotices, refreshNotices } from './followNotices.ts'
// Marking what was shown lives next door, loaded only by the discussion sheet; its tests stay with the service and sign-in setup they share.
import { markThreadsRead } from './markThreadsRead.ts'

const recordReadThreads = vi.hoisted(() => vi.fn())
vi.mock('./discussionHistory.ts', () => ({ recordReadThreads, readHistory: () => [] }))

const LINK = 'abcdefghijklmnop'
const DOMAIN = 'acme.example'
const ORIGINAL = firebaseAuth()
const MINUTE = 60_000

let service: ReturnType<typeof fakeTeamService>
let signedIn: SignedIn | null
const listeners = new Set<(who: SignedIn | null) => void>()
let page: EventTarget & { visibilityState: string }
let stop: () => void = () => {}
let asks: string[]
let now: number

function signIn(uid: string | null) {
  signedIn = uid === null ? null : { uid, hd: DOMAIN, email: `${uid}@${DOMAIN}` }
  for (const listen of listeners) listen(signedIn)
}
const waiting = () => useNotices.getState().notices.map((one) => `${one.kind} ${one.messages}`)
const settled = (expected: string[]) => vi.waitFor(() => expect(waiting()).toEqual(expected))
/** Lets every request already sent be answered. */
const quiet = () => new Promise((done) => setTimeout(done, 5))
const comeBack = async (after: number) => {
  now += after
  page.dispatchEvent(new Event('visibilitychange'))
  await quiet()
}

/** Sends one change to the service as this person, the way another browser would. */
async function post(uid: string, body: FeedbackRequest): Promise<string> {
  const response = await service.request(`https://share.example/s/${LINK}/feedback`, { method: 'POST', headers: { Authorization: `Bearer ${uid}` }, body: JSON.stringify(body) })
  expect(response.ok).toBe(true)
  return ((await response.json()) as { id: string }).id
}
async function threads(uid = 'ana'): Promise<FeedbackThread[]> {
  const read = await fetchLinkFeedback(LINK, uid)
  if (!read.ok) throw new Error(read.reason)
  return read.value.threads
}
async function ask(uid: string) {
  const read = await fetchLinkFeedback(LINK, uid)
  if (!read.ok) throw new Error(read.reason)
  return post(uid, { action: 'start', linkMadeAt: read.value.linkMadeAt, version: 1, anchor: { kind: 'link' }, text: 'Why?' })
}

beforeEach(async () => {
  now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('document', page)
  service = fakeTeamService()
  for (const uid of ['ana', 'ben']) service.signUp(uid, DOMAIN)
  asks = []
  shareServiceIs('https://share.example')
  shareFetchIs((input, init) => {
    const { pathname } = new URL(String(input))
    if (pathname.startsWith('/me/notices')) asks.push(pathname)
    return service.request(input, init)
  })
  signedIn = null
  firebaseAuthIs({
    available: true, current: () => signedIn, idToken: async () => signedIn?.uid ?? null, signInWithGithub: async () => null, signInWithGoogle: async () => null, signOut: async () => {},
    whenChanged: (listen) => { listeners.add(listen); listen(signedIn); return () => listeners.delete(listen) },
  })
  signIn('ana')
  const diagram = { version: 2 as const, diagrams: [{ id: 'orders', name: 'Orders', model: emptyModel() }] }
  expect((await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen: null, diagram, audience: 'workspace' }, 'ana')).ok).toBe(true)
})
afterEach(() => {
  stop()
  stop = () => {}
  listeners.clear()
  useUi.setState({ library: false })
  useNotices.getState().clear()
  shareServiceIs(null)
  shareFetchIs((input, init) => fetch(input, init))
  firebaseAuthIs(ORIGINAL)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('asks when the page starts, and again on return to the tab at most every 5 minutes', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  await ask('ben')
  await comeBack(4 * MINUTE)
  expect(asks).toHaveLength(1)
  await comeBack(MINUTE)
  await settled(['question 1', 'question 1'])
  page.visibilityState = 'hidden'
  await comeBack(10 * MINUTE)
  expect(asks).toHaveLength(2)
})

it('asks when the Library is opened, with the same wait', async () => {
  stop = followNotices()
  await quiet()
  useUi.getState().setLibrary(true)
  await quiet()
  expect(asks).toHaveLength(1)
  useUi.getState().setLibrary(false)
  now += 5 * MINUTE
  await ask('ben')
  useUi.getState().setLibrary(true)
  await settled(['question 1'])
})

it('asks when the inbox is opened, with the same wait', async () => {
  stop = followNotices()
  await quiet()
  useUi.getState().setInbox(true)
  await quiet()
  expect(asks).toHaveLength(1)
  useUi.getState().setInbox(false)
  now += 5 * MINUTE
  await ask('ben')
  useUi.getState().setInbox(true)
  await settled(['question 1'])
})

it('shows one account nothing of another, even when the first answer is late', async () => {
  await ask('ben')
  const gate = promiseGate()
  shareFetchIs(async (input, init) => {
    const answer = await service.request(input, init)
    if (new Headers(init?.headers).get('Authorization') === 'Bearer ana') await gate.promise
    return answer
  })
  stop = followNotices()
  await quiet()
  signIn('ben')
  gate.resolve()
  await quiet()
  expect(waiting()).toEqual([])
  signIn('ana')
  await settled(['question 1'])
  signIn(null)
  expect(waiting()).toEqual([])
})

it('keeps the list when the service does not answer, and drops it when the sign-in is refused', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  shareFetchIs(async () => { throw new TypeError('offline') })
  await comeBack(5 * MINUTE)
  expect(waiting()).toEqual(['question 1'])
  shareFetchIs(async () => Response.json({ error: 'word' }, { status: 401 }))
  await comeBack(5 * MINUTE)
  expect(waiting()).toEqual([])
})

it('stamps the list with the moment it was heard, so the ages in it are said by one clock', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  expect(useNotices.getState().shownAt).toBe(now)
})

it('marks a thread read once it was shown, here and on the service', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  const shown = await threads()
  await Promise.all([markThreadsRead(shown), markThreadsRead(shown)])
  expect(waiting()).toEqual([])
  expect(asks).toEqual(['/me/notices', '/me/notices/read'])
  await comeBack(5 * MINUTE)
  expect(waiting()).toEqual([])
})

it('keeps a reply that is newer than the messages shown', async () => {
  const id = await ask('ana')
  const old = await threads()
  await post('ben', { action: 'reply', id, text: 'Because' })
  stop = followNotices()
  await settled(['reply 2'])
  await markThreadsRead(old)
  expect(asks).toEqual(['/me/notices'])
  expect(waiting()).toEqual(['reply 2'])
})

it('does not bring back a thread from a list asked for before it was read', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  const gate = promiseGate()
  shareFetchIs(async (input, init) => {
    const answer = await service.request(input, init)
    if (new URL(String(input)).pathname === '/me/notices') await gate.promise
    return answer
  })
  await comeBack(5 * MINUTE)
  await markThreadsRead(await threads())
  gate.resolve()
  await quiet()
  expect(waiting()).toEqual([])
})

it('keeps a thread waiting when marking it read did not go through, and tries again when it is next shown', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  const shown = await threads()
  shareFetchIs(async () => { throw new TypeError('offline') })
  await markThreadsRead(shown)
  expect(waiting()).toEqual(['question 1'])
  shareFetchIs((input, init) => service.request(input, init))
  await markThreadsRead(shown)
  expect(waiting()).toEqual([])
})

it('keeps the refusal of the last ask, and clears it when an ask succeeds', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  expect(useNotices.getState().refusal).toBeNull()
  shareFetchIs(async () => Response.json({ error: 'word' }, { status: 401 }))
  await comeBack(5 * MINUTE)
  expect(waiting()).toEqual([])
  expect(useNotices.getState().refusal).toBe('word')
  shareFetchIs((input, init) => service.request(input, init))
  refreshNotices()
  await settled(['question 1'])
  expect(useNotices.getState().refusal).toBeNull()
})

it('keeps the list through a passing refusal, with no refusal stored', async () => {
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  shareFetchIs(async () => { throw new TypeError('offline') })
  await comeBack(5 * MINUTE)
  expect(waiting()).toEqual(['question 1'])
  expect(useNotices.getState().refusal).toBeNull()
})

it('asks again at once when the inbox retries, and nothing when nobody is signed in', async () => {
  refreshNotices()
  await quiet()
  expect(asks).toEqual([])
  await ask('ben')
  stop = followNotices()
  await settled(['question 1'])
  refreshNotices()
  await quiet()
  expect(asks).toEqual(['/me/notices', '/me/notices'])
})

describe('the history of what was read', () => {
  it('records the threads a successful read consumed, with ids and no message text', async () => {
    await ask('ben')
    stop = followNotices()
    await settled(['question 1'])
    recordReadThreads.mockClear()
    await markThreadsRead(await threads())
    expect(recordReadThreads).toHaveBeenCalledExactlyOnceWith([
      { link: LINK, thread: expect.any(String), title: 'Orders', words: 'Whole link', at: expect.any(String), messages: 1 },
    ])
    for (const call of recordReadThreads.mock.calls) expect(JSON.stringify(call)).not.toContain('Why?')
  })

  it('records nothing where the read did not go through', async () => {
    await ask('ben')
    stop = followNotices()
    await settled(['question 1'])
    const shown = await threads()
    recordReadThreads.mockClear()
    shareFetchIs(async () => { throw new TypeError('offline') })
    await markThreadsRead(shown)
    expect(recordReadThreads).not.toHaveBeenCalled()
  })
})
