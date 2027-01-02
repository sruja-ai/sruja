import { afterEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { Reply } from '../io/shareRequest.ts'
import { followForAccount } from './followForAccount.ts'

const original = firebaseAuth()
const google: SignedIn = { uid: 'ana', email: 'ana@example.com', hd: 'example.com' }
const github: SignedIn = { ...google, hd: null, provider: 'github', personalGithub: true }

afterEach(() => firebaseAuthIs(original))

it.each([['Google to GitHub', google, github], ['GitHub to Google', github, google]])('drops what was heard, and a late answer, on a switch from %s', async (_label, before, after) => {
  let who = before
  let tellAuth: (who: SignedIn) => void = () => {}
  firebaseAuthIs({
    ...original, available: true, current: () => who, idToken: async () => 'token',
    whenChanged: (heard) => { tellAuth = heard; return () => {} },
  })
  const answers: ((reply: Reply<string>) => void)[] = []
  const tell = vi.fn()
  const following = followForAccount(() => new Promise<Reply<string>>((resolve) => answers.push(resolve)), tell)
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  answers[0]!({ ok: true, value: 'first list' })
  await vi.waitFor(() => expect(tell).toHaveBeenLastCalledWith({ status: 'ready', heard: 'first list', refusal: null, at: expect.any(Number) }))

  // The same sign-in told again, as after a token refresh, asks nothing and clears nothing.
  tellAuth({ ...before })
  expect(tell).toHaveBeenLastCalledWith({ status: 'ready', heard: 'first list', refusal: null, at: expect.any(Number) })

  following.refresh()
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  who = after
  tellAuth(after)
  expect(tell).toHaveBeenLastCalledWith({ status: 'loading', heard: null, refusal: null, at: expect.any(Number) })
  await vi.waitFor(() => expect(answers).toHaveLength(3))
  answers[1]!({ ok: true, value: 'late list' })
  answers[2]!({ ok: true, value: 'second list' })
  await vi.waitFor(() => expect(tell).toHaveBeenLastCalledWith({ status: 'ready', heard: 'second list', refusal: null, at: expect.any(Number) }))
  expect(tell.mock.calls.every(([state]) => state.heard !== 'late list')).toBe(true)
  following.stop()
})

it('stamps the moment each answer was heard, so ages are said by one clock', async () => {
  const NOW = Date.parse('2026-12-20T10:00:00.000Z')
  let now = NOW
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  firebaseAuthIs({
    ...original, available: true, current: () => google, idToken: async () => 'token',
    whenChanged: () => () => {},
  })
  const answers: ((reply: Reply<string>) => void)[] = []
  const tell = vi.fn()
  const following = followForAccount(() => new Promise<Reply<string>>((resolve) => answers.push(resolve)), tell)
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  answers[0]!({ ok: true, value: 'first list' })
  await vi.waitFor(() => expect(tell).toHaveBeenLastCalledWith({ status: 'ready', heard: 'first list', refusal: null, at: NOW }))
  now = NOW + 30_000
  following.refresh()
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  answers[1]!({ ok: true, value: 'second list' })
  await vi.waitFor(() => expect(tell).toHaveBeenLastCalledWith({ status: 'ready', heard: 'second list', refusal: null, at: NOW + 30_000 }))
  following.stop()
})
