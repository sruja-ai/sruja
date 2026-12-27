import { endTeamShare } from '../io/ownedShares.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { FeedbackRequest } from '../io/linkFeedback.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { changeLinkAccess } from '../io/teamAccess.ts'
import { fetchLinkFeedback } from '../io/teamFeedback.ts'
import { emptyModel } from '../model/defaults.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { followLinkFeedback } from './followLinkFeedback.ts'
import type { LinkFeedbackState } from './followLinkFeedback.ts'

const LINK = 'abcdefghijklmnop'
const DOMAIN = 'acme.example'
const ORIGINAL = firebaseAuth()

let service: ReturnType<typeof fakeTeamService>
let signedIn: SignedIn | null
let token: () => Promise<string | null>
const listeners = new Set<(who: SignedIn | null) => void>()
let state: LinkFeedbackState
let follower: ReturnType<typeof followLinkFeedback> | undefined

function signIn(uid: string | null) {
  signedIn = uid === null ? null : { uid, hd: DOMAIN, email: `${uid}@${DOMAIN}` }
  for (const listen of listeners) listen(signedIn)
}
function follow() {
  follower = followLinkFeedback(LINK, (next) => { state = next })
  return follower
}
const settled = (status: LinkFeedbackState['status']) => vi.waitFor(() => expect(state.status).toBe(status))
const texts = () => state.feedback?.threads.map((thread) => thread.messages.map((message) => message.text))

/** Sends one change to the service as this person, the way another browser would. */
async function post(uid: string, body: FeedbackRequest): Promise<string> {
  const response = await service.request(`https://share.example/s/${LINK}/feedback`, { method: 'POST', headers: { Authorization: `Bearer ${uid}` }, body: JSON.stringify(body) })
  expect(response.ok).toBe(true)
  return ((await response.json()) as { id: string }).id
}
async function start(uid: string, text: string) {
  const read = await fetchLinkFeedback(LINK, uid)
  if (!read.ok) throw new Error(read.reason)
  return post(uid, { action: 'start', linkMadeAt: read.value.linkMadeAt, version: 1, anchor: { kind: 'link' }, text })
}

beforeEach(async () => {
  service = fakeTeamService()
  for (const uid of ['ana', 'ben']) service.signUp(uid, DOMAIN)
  service.signUp('eve', 'other.example')
  token = async () => signedIn?.uid ?? null
  signIn('ana')
  firebaseAuthIs({
    ...ORIGINAL, available: true, current: () => signedIn, idToken: () => token(),
    whenChanged: (heard) => {
      listeners.add(heard)
      return () => { listeners.delete(heard) }
    },
  })
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  const sent = await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen: null, diagram: emptyModel(), audience: 'named' }, 'ana')
  expect(sent.ok).toBe(true)
  expect((await changeLinkAccess(LINK, { action: 'add-reader', email: `ben@${DOMAIN}` }, 'ana')).ok).toBe(true)
})

afterEach(() => {
  follower?.stop()
  follower = undefined
  listeners.clear()
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

describe('following the discussion of a team link', () => {
  it('hears what a teammate wrote when asked again', async () => {
    follow()
    await settled('ready')
    expect(texts()).toEqual([])

    const id = await start('ben', 'Why a queue?')
    await post('ana', { action: 'reply', id, text: 'It smooths the peaks.' })
    follower!.refresh()
    await vi.waitFor(() => expect(texts()).toEqual([['Why a queue?', 'It smooths the peaks.']]))
    expect(state.feedback!.threads[0]!.messages.map((message) => message.by)).toEqual([`ben@${DOMAIN}`, `ana@${DOMAIN}`])
  })

  it('takes the threads away from a reader who was removed', async () => {
    await start('ana', 'For readers only')
    signIn('ben')
    follow()
    await settled('ready')
    expect(texts()).toEqual([['For readers only']])

    await changeLinkAccess(LINK, { action: 'remove-reader', email: `ben@${DOMAIN}` }, 'ana')
    follower!.refresh()
    await settled('refused')
    expect(state).toEqual({ status: 'refused', feedback: null, trouble: 'Ask the owner to add you as a reader of this team link.' })
  })

  it('asks for a new sign-in when the service finds this one too old', async () => {
    follow()
    await settled('ready')
    shareFetchIs(async () => Response.json({ error: 'word' }, { status: 401 }))
    follower!.refresh()
    await settled('refused')
    expect(state).toMatchObject({ feedback: null, needsSignIn: true })
  })

  it('takes the threads away once the link has stopped', async () => {
    await start('ana', 'Before the end')
    follow()
    await settled('ready')
    await endTeamShare(LINK, 'ana')
    follower!.refresh()
    await settled('refused')
    expect(state.feedback).toBeNull()
  })

  it('shows nothing to someone from another Workspace, and asks a person who is signed out to sign in', async () => {
    signIn('eve')
    follow()
    await settled('refused')
    expect(state.feedback).toBeNull()
    signIn(null)
    await settled('signed-out')
    expect(state).toEqual({ status: 'signed-out', feedback: null, trouble: null })
  })

  it('drops an answer that arrives after another account has signed in', async () => {
    await start('ana', 'For readers only')
    const gate = promiseGate()
    shareFetchIs(async (input, init) => {
      const answer = await service.request(input, init)
      if (new Headers(init?.headers).get('Authorization') === 'Bearer ana') await gate.promise
      return answer
    })
    const told: LinkFeedbackState[] = []
    follower = followLinkFeedback(LINK, (next) => { state = next; told.push(next) })
    signIn('eve')
    await settled('refused')
    gate.resolve()
    await new Promise((done) => setTimeout(done))
    expect(told.every((one) => one.feedback === null)).toBe(true)
  })

  it('keeps what was heard while the page is offline, and hears more once it is back', async () => {
    await start('ana', 'Before the tunnel')
    follow()
    await settled('ready')

    token = () => Promise.reject(new Error('offline'))
    follower!.refresh()
    await settled('refused')
    expect(texts()).toEqual([['Before the tunnel']])
    expect(state.trouble).toBe('The share service did not answer. Try the link again in a moment.')

    token = async () => 'ana'
    await start('ben', 'After it')
    follower!.refresh()
    await settled('ready')
    expect(texts()).toEqual([['Before the tunnel'], ['After it']])
  })

  it('refuses an answer with a thread it cannot read, rather than leave one out', async () => {
    await start('ana', 'Whole')
    shareFetchIs(async (input, init) => {
      const body = (await (await service.request(input, init)).json()) as { threads: object[] }
      return Response.json({ ...body, threads: [...body.threads, { id: 'half' }] })
    })
    follow()
    await settled('refused')
    expect(state.feedback).toBeNull()
  })

  it('tells nothing more once stopped', async () => {
    const heard = vi.fn()
    const { stop } = followLinkFeedback(LINK, heard)
    stop()
    signIn('ben')
    await new Promise((done) => setTimeout(done))
    expect(heard).toHaveBeenCalledTimes(1)
    expect(listeners.size).toBe(0)
  })
})
