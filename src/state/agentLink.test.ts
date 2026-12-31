import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LinkRefused, type LocalLinkClient } from '../io/localLink/client.ts'
import { model, node } from '../testing/fixtures.ts'
import { agentLinkClient, clearSuggestion, endAgentLink, rememberShared, startAgentLink, stopAgentLink, SUGGESTION_POLL_MS, useAgentLink } from './agentLink.ts'

const suggestion = { suggestionId: 'first', baseRevision: 'sha256:a', patch: { patchVersion: 1, operations: [] }, reason: 'Why', source: { file: 'a.ts' } }
const drawing = model([node('a', 'service')], [])
let waiting: unknown
const readOpen = vi.fn(async (): Promise<{ revision: string | null; suggestion: unknown; client: unknown }> => ({ revision: 'sha256:a', suggestion: waiting && structuredClone(waiting), client: null }))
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
  startAgentLink(client, 'orders', 'orders.json')
  rememberShared('sha256:a', drawing, 'Orders')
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
  let answer!: (value: { revision: string | null; suggestion: unknown; client: unknown }) => void
  readOpen.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
  await poll()
  await clearSuggestion()
  expect(clear).toHaveBeenCalledWith('sha256:a', 'first')
  answer({ revision: 'sha256:a', suggestion, client: null })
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

it('ends at once when the link refuses, and keeps trying one that does not answer', async () => {
  for (let i = 0; i < 4; i++) readOpen.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  await poll()
  expect(now().status).toBe('linked')
  await vi.advanceTimersByTimeAsync(500)
  expect(now()).toMatchObject({ status: 'silent', diagramId: 'orders' })
  await poll(2)
  expect(now().status).toBe('linked')

  readOpen.mockRejectedValueOnce(new LinkRefused(410, 'stopped'))
  await poll()
  expect(now().status).toBe('ended')
  const reads = readOpen.mock.calls.length
  await poll(3)
  expect(readOpen).toHaveBeenCalledTimes(reads)
})

it('keeps a new suggestion for the same revision when the previous discard response was lost', async () => {
  waiting = suggestion
  await poll()
  const next = { ...suggestion, suggestionId: 'second' }
  clear.mockImplementationOnce(async () => {
    waiting = next
    throw new LinkRefused(0, 'offline')
  })
  await clearSuggestion()
  await poll(2)
  expect(clear).toHaveBeenCalledTimes(1)
  expect(now().suggestion).toEqual(next)
  await clearSuggestion()
  expect(clear).toHaveBeenLastCalledWith('sha256:a', 'second')
})

it('lets the person decide again when an older link gives no suggestion id and a clear is uncertain', async () => {
  waiting = { ...suggestion, suggestionId: undefined }
  await poll()
  clear.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  await clearSuggestion()
  await poll(2)
  expect(clear).toHaveBeenCalledTimes(1)
  expect(now().suggestion?.reason).toBe('Why')
})

it('asks again to clear a settled suggestion the link did not answer for, and does not show it', async () => {
  waiting = suggestion
  await poll()
  clear.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  await clearSuggestion()
  await poll()
  expect(clear).toHaveBeenCalledTimes(2)
  expect(now().suggestion).toBeNull()
  // The agent may then make another for the same drawing.
  waiting = { ...suggestion, reason: 'Another' }
  await poll(2)
  expect(now().suggestion?.reason).toBe('Another')
})

it.each([[null, true], [410, true], [500, false], [0, false]])('lets go of the link on Stop, and says whether it was confirmed (%s)', async (status, isStopConfirmed) => {
  close.mockClear()
  if (status !== null) stop.mockRejectedValueOnce(new LinkRefused(status, 'refused'))
  await stopAgentLink()
  expect(now()).toMatchObject({ status: 'ended', suggestion: null, isStopConfirmed })
  expect(close).toHaveBeenCalledOnce()
})

it('names the client of an Ask and the shared revision as the link says them, and gives the client to an Ask', async () => {
  expect(now()).toMatchObject({ client: null, revision: null })
  readOpen.mockResolvedValueOnce({ revision: 'sha256:b', suggestion: null, client: { name: 'Codex', access: 'Codex runs in /p.' } })
  await poll()
  expect(now()).toMatchObject({ revision: 'sha256:b', client: { name: 'Codex', access: 'Codex runs in /p.' } })
  expect(agentLinkClient()).toBe(client)
  endAgentLink()
  expect(agentLinkClient()).toBeNull()
})
