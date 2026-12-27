import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LinkRefused, type LocalLinkClient } from '../io/localLink/client.ts'
import { model, node } from '../testing/fixtures.ts'
import { clearSuggestion, endAgentLink, rememberShared, startAgentLink, stopAgentLink, SUGGESTION_POLL_MS, useAgentLink } from './agentLink.ts'

const suggestion = { baseRevision: 'sha256:a', patch: { patchVersion: 1, operations: [] }, reason: 'Why', source: { file: 'a.ts' } }
const drawing = model([node('a', 'service')], [])
let waiting: unknown
const readOpen = vi.fn(async () => ({ revision: 'sha256:a', suggestion: waiting && structuredClone(waiting) }))
const clear = vi.fn(async () => { waiting = null })
const stop = vi.fn(async () => {})
const close = vi.fn()
const client = { readOpen, clearSuggestion: clear, stop, close } as unknown as LocalLinkClient
const poll = (times = 1) => vi.advanceTimersByTimeAsync(SUGGESTION_POLL_MS * times)
const now = () => useAgentLink.getState()

beforeEach(() => {
  vi.useFakeTimers()
  waiting = null
  for (const mock of [readOpen, clear, stop]) mock.mockClear()
  startAgentLink(client, 'orders')
  rememberShared('sha256:a', drawing)
})
afterEach(() => {
  endAgentLink()
  vi.useRealTimers()
})

it('shows a suggestion with the drawing the agent read, and leaves it alone on the next reads', async () => {
  waiting = suggestion
  await poll()
  expect(now()).toMatchObject({ status: 'linked', diagramId: 'orders', suggestion })
  expect(now().base).toBe(drawing)
  const shown = now().suggestion
  await poll(3)
  expect(now().suggestion).toBe(shown)
})

it('says the base is not known for a revision the page never shared', async () => {
  waiting = { ...suggestion, baseRevision: 'sha256:other' }
  await poll()
  expect(now().suggestion).not.toBeNull()
  expect(now().base).toBeNull()
})

it('clears a suggestion on the link too, and ignores a read that began before', async () => {
  waiting = suggestion
  await poll()
  let answer!: (value: { revision: string; suggestion: unknown }) => void
  readOpen.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
  await poll()
  await clearSuggestion()
  expect(clear).toHaveBeenCalledWith('sha256:a')
  answer({ revision: 'sha256:a', suggestion })
  await vi.advanceTimersByTimeAsync(0)
  expect(now().suggestion).toBeNull()
})

it('does not show a suggestion again while the link is still clearing it', async () => {
  waiting = suggestion
  await poll()
  let cleared!: () => void
  clear.mockImplementationOnce(() => new Promise((resolve) => { cleared = () => { waiting = null; resolve() } }))
  const clearing = clearSuggestion()
  await poll(2)
  expect(now().suggestion).toBeNull()
  cleared()
  await clearing
  await poll()
  expect(now().suggestion).toBeNull()
})

it('ends at once when the link refuses, and only after three unanswered reads', async () => {
  readOpen.mockRejectedValueOnce(new LinkRefused(410, 'stopped'))
  await poll()
  expect(now().status).toBe('ended')

  startAgentLink(client, 'orders')
  for (let i = 0; i < 3; i++) readOpen.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  await poll()
  expect(now().status).toBe('linked')
  await vi.advanceTimersByTimeAsync(500)
  expect(now().status).toBe('ended')
  const reads = readOpen.mock.calls.length
  await poll(3)
  expect(readOpen).toHaveBeenCalledTimes(reads)
})

it.each([500, 0])('stays linked when the link does not confirm the stop (%s), then stops', async (status) => {
  stop.mockRejectedValueOnce(new LinkRefused(status, 'refused'))
  await expect(stopAgentLink()).rejects.toThrow()
  expect(now().status).toBe('linked')
  close.mockClear()
  await stopAgentLink()
  expect(now()).toMatchObject({ status: 'ended', suggestion: null })
  expect(close).toHaveBeenCalledOnce()
})
