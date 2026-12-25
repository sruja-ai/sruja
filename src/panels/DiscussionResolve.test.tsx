import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))

import { DiscussionResolve } from './DiscussionResolve.tsx'

const ORIGINAL = firebaseAuth()
const request = vi.fn<typeof fetch>()
const [onAnswer, onMoved] = [vi.fn(), vi.fn()]
let thread: FeedbackThread
const panel = panelTest(() => renderToStaticMarkup(<DiscussionResolve share="abcdefghijklmnop" thread={thread} onAnswer={onAnswer} onMoved={onMoved} />))
const press = async (name: string) => {
  panel.draw()
  panel.click(name)
  await new Promise((done) => setTimeout(done, 0))
  return panel.draw()
}

beforeEach(() => {
  for (const mock of [request, onAnswer, onMoved]) mock.mockReset()
  thread = { id: 't', version: 1, anchor: { kind: 'link' }, words: 'Whole link', messages: [], resolved: false, canResolve: true, current: true, inHistory: true }
  firebaseAuthIs({ ...ORIGINAL, idToken: async () => 'ana' })
  shareServiceIs('https://share.example')
  shareFetchIs(request)
  panel.reset()
})
afterEach(() => {
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it.each([[false, 'Resolve: Whole link', 'resolve'], [true, 'Reopen: Whole link', 'reopen']])('changes a thread whose resolved is %s, once', async (resolved, name, action) => {
  thread = { ...thread, resolved }
  request.mockResolvedValue(Response.json({ id: 't' }))
  panel.draw()
  panel.button(name).onClick()
  panel.draw()
  panel.button(name).onClick()
  await new Promise((done) => setTimeout(done, 0))
  expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ action, id: 't' }])
  expect(onMoved.mock.calls).toEqual([[!resolved]])
  expect(onAnswer).toHaveBeenCalledOnce()
})

it.each([
  ['no answer', () => Promise.reject(new TypeError('offline')), 'may not have been done'],
  ['a refusal of the right', async () => Response.json({ error: 'word' }, { status: 403 }), 'This account cannot do that here.'],
  ['writing switched off', async () => Response.json({ error: 'setup' }, { status: 503 }), 'switched off'],
])('never says that the thread moved after %s, and reads the discussion again', async (_what, answer, words) => {
  request.mockImplementation(answer)
  expect(await press('Resolve: Whole link')).toContain(words)
  expect(onMoved).not.toHaveBeenCalled()
  expect(onAnswer).toHaveBeenCalledOnce()
})
