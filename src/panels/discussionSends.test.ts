import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'
import { onSendSettled, runningSend, sendDiscussionChange, sendDraft } from './discussionSends.ts'
import type { SendReply } from './discussionSends.ts'

const ORIGINAL = firebaseAuth()
const PLACE = 'link:thread'
const SENT: SendReply = { ok: true, value: { id: 't' } }
let uid: string
let gate: ReturnType<typeof promiseGate>
const taken = async () => {
  await gate.promise
  return SENT
}

beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) })
  uid = 'ana'
  gate = promiseGate()
  firebaseAuthIs({ ...ORIGINAL, current: () => ({ uid, email: null, hd: null }) })
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('sends once at a time for a place, and tells when the send has settled', async () => {
  const [send, settled] = [vi.fn(taken), vi.fn()]
  const stop = onSendSettled(settled)
  const first = sendDraft(PLACE, ' Hello ', send)
  expect(sendDraft(PLACE, 'Hello', send)).toBe(first)
  expect(runningSend(PLACE)).toBe(first)
  expect(settled).not.toHaveBeenCalled()
  gate.resolve()
  await first
  expect(send.mock.calls).toEqual([['Hello']])
  expect(settled).toHaveBeenCalledOnce()
  expect(runningSend(PLACE)).toBeNull()
  stop()
})

it('forgets only the text that was sent', async () => {
  keepDiscussionDraft(PLACE, 'Sent')
  const sending = sendDraft(PLACE, 'Sent', taken)
  keepDiscussionDraft(PLACE, 'Written since')
  gate.resolve()
  await sending
  expect(discussionDraft(PLACE)).toBe('Written since')
})

it('leaves the same text of another account that signed in during the send', async () => {
  keepDiscussionDraft(PLACE, 'Yes')
  const sending = sendDraft(PLACE, 'Yes', taken)
  uid = 'ben'
  expect(runningSend(PLACE)).toBeNull()
  keepDiscussionDraft(PLACE, 'Yes')
  gate.resolve()
  await sending
  expect(discussionDraft(PLACE)).toBe('Yes')
})

it('sends nothing when another account signs in while the token is on its way', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ id: 't' }))
  shareServiceIs('https://share.example')
  shareFetchIs(request)
  firebaseAuthIs({
    ...ORIGINAL, current: () => ({ uid, email: null, hd: null }),
    idToken: async () => {
      await gate.promise
      return uid
    },
  })
  const change = { action: 'reply', id: 't', text: 'From Ana' } as const
  const sending = sendDiscussionChange('abcdefghijklmnop', change)
  uid = 'ben'
  gate.resolve()
  expect(await sending).toBeNull()
  expect(request).not.toHaveBeenCalled()
  expect(await sendDiscussionChange('abcdefghijklmnop', change)).toEqual(SENT)
})

const google = { uid: 'ana', email: null, hd: 'example.com' }
const github = { uid: 'ana', email: null, hd: null, provider: 'github' } as const

it.each([['Google to GitHub', google, github], ['GitHub to Google', github, google]])('keeps a send and its draft with the sign-in that made it when the account goes from %s', async (_label, before, after) => {
  let who: typeof google | typeof github = before
  const request = vi.fn<typeof fetch>(async () => Response.json({ id: 't' }))
  shareServiceIs('https://share.example')
  shareFetchIs(request)
  firebaseAuthIs({ ...ORIGINAL, current: () => who, idToken: async () => { await gate.promise; return 'token' } })
  keepDiscussionDraft(PLACE, 'Yes')
  const sending = sendDraft(PLACE, 'Yes', (text) => sendDiscussionChange('abcdefghijklmnop', { action: 'reply', id: 't', text }))
  who = after
  expect(runningSend(PLACE)).toBeNull()
  expect(discussionDraft(PLACE)).toBe('')
  gate.resolve()
  expect(await sending).toBeNull()
  expect(request).not.toHaveBeenCalled()
  who = before
  expect(discussionDraft(PLACE)).toBe('Yes')
})
