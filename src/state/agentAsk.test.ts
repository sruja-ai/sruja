import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AskRequest, AskTurn } from '../io/agentAsk.ts'
import { LinkRefused } from '../io/localLink/client.ts'
import type { LocalLinkClient } from '../io/localLink/client.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { rememberShared, allowSharing, endAgentLink, startAgentLink, SUGGESTION_POLL_MS, useAgentLink } from './agentLink.ts'
import { ASK_POLL_MS, ask, cancelAsk, closeAsk, openAsk, useAgentAsk } from './agentAsk.ts'
import { useUi } from './ui.ts'

const REVISION = `sha256:${'a'.repeat(64)}`
const running = (requestId: string): AskTurn => ({ requestId, baseRevision: REVISION, state: 'running', progress: [], answer: null, reason: null, usage: null })
const answered = (requestId: string): AskTurn => ({ ...running(requestId), state: 'answered', answer: 'Through an event.', progress: ['Running: ls'] })

/** What the link holds of the turn, as a stand-in link answers it. */
let held: AskTurn | null = null
const askTurn = vi.fn(async (request: AskRequest) => {
  held = running(request.requestId)
  return { requestId: request.requestId }
})
const readTurn = vi.fn(async () => (held === null ? null : structuredClone(held)))
const cancelTurn = vi.fn(async (_requestId: string) => {})
let clientNamed: unknown = { name: 'Codex', access: 'Codex runs in /p.' }
const client = {
  askTurn, readTurn, cancelTurn,
  readOpen: async () => ({ revision: REVISION, suggestion: null, client: clientNamed }),
  close: vi.fn(),
} as unknown as LocalLinkClient

const now = () => useAgentAsk.getState()
/** Links, allows, and lets the link say what it holds once, so the page knows the client and the revision. */
const linked = async () => {
  useDiagrams.setState({ id: 'orders', name: 'Orders' })
  startAgentLink(client, 'orders', 'orders.json')
  rememberShared(REVISION, useDiagram.getState().model, useDiagrams.getState().name)
  allowSharing()
  await vi.advanceTimersByTimeAsync(SUGGESTION_POLL_MS)
}
const select = (edges: string[] = ['read']) => useUi.getState().select({ nodes: [], edges })

beforeEach(async () => {
  vi.useFakeTimers()
  held = null
  clientNamed = { name: 'Codex', access: 'Codex runs in /p.' }
  for (const mock of [askTurn, readTurn, cancelTurn]) mock.mockReset()
  useAgentAsk.setState({ isOpen: false, turn: null, refusal: null, isSending: false })
  await linked()
  select()
})
afterEach(() => {
  endAgentLink()
  vi.useRealTimers()
})

it('sends one question bound to the diagram, the selection, the revision and a fresh id, then follows the turn to its answer', async () => {
  expect(useAgentLink.getState()).toMatchObject({ client: { name: 'Codex' }, revision: REVISION })
  await ask('How can Reporting get totals?')
  expect(askTurn).toHaveBeenCalledOnce()
  const request = askTurn.mock.calls[0]![0]
  expect(request).toMatchObject({ question: 'How can Reporting get totals?', baseRevision: REVISION, selection: { nodes: [], edges: ['read'] } })
  expect(request.requestId).toMatch(/^[0-9a-f-]{36}$/)
  expect(now()).toMatchObject({ isSending: false, refusal: null, turn: { requestId: request.requestId, state: 'running', diagramId: 'orders' } })

  readTurn.mockClear()
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  expect(readTurn).toHaveBeenCalledOnce()
  expect(now().turn?.state).toBe('running')

  held = answered(request.requestId)
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  expect(now().turn).toMatchObject({ state: 'answered', answer: 'Through an event.', progress: ['Running: ls'], diagramId: 'orders' })
  // A settled turn is not asked about again.
  readTurn.mockClear()
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS * 5)
  expect(readTurn).not.toHaveBeenCalled()
})

it('ignores an in-flight send if the file changed and came back', async () => {
  const pending = ask('Check the contract?')
  useDiagrams.setState({ id: 'elsewhere' })
  useDiagrams.setState({ id: 'orders' })
  await pending
  expect(now().turn).toBeNull()
  expect(now().isSending).toBe(false)
  expect(cancelTurn).toHaveBeenCalledTimes(1)
})

it('does not send while a turn runs, or while a send is on its way', async () => {
  let answer!: (requestId: string) => void
  askTurn.mockImplementationOnce((request) => new Promise((resolve) => { answer = () => resolve({ requestId: request.requestId }) }))
  const first = ask('One?')
  expect(now().isSending).toBe(true)
  await ask('Two?')
  expect(now().isSending).toBe(true)
  answer('ask-1')
  await first
  expect(askTurn).toHaveBeenCalledOnce()
  await ask('Three?')
  expect(askTurn).toHaveBeenCalledOnce()
  expect(now().turn?.state).toBe('running')
})

it('sends nothing without a client, a shared revision or a selection, and says why the link refused a send', async () => {
  clientNamed = null
  await vi.advanceTimersByTimeAsync(SUGGESTION_POLL_MS)
  await ask('How?')
  expect(askTurn).not.toHaveBeenCalled()
  expect(now().refusal).toMatch(/not available/i)

  clientNamed = { name: 'Codex', access: 'in /p' }
  await linked()
  select([])
  await ask('How?')
  expect(askTurn).not.toHaveBeenCalled()
  expect(now().refusal).toMatch(/select/i)

  select()
  useAgentLink.setState({ revision: null })
  await ask('How?')
  expect(askTurn).not.toHaveBeenCalled()
  expect(now().refusal).toMatch(/shared|open/i)

  useAgentLink.setState({ revision: REVISION })
  askTurn.mockRejectedValueOnce(new LinkRefused(409, 'stale', 'the diagram changed since you looked'))
  await ask('How?')
  expect(now()).toMatchObject({ isSending: false, turn: null, refusal: 'the diagram changed since you looked' })

  expect(readTurn).not.toHaveBeenCalled()
  askTurn.mockRejectedValueOnce(new TypeError('fetch failed'))
  await ask('How?')
  expect(now().turn).toBeNull()
  expect(now().refusal).not.toBeNull()
})

it('recovers a question accepted before the response was lost and stops only that request', async () => {
  askTurn.mockImplementationOnce(async ({ requestId }) => {
    held = { ...running(requestId), progress: ['Reading the drawing'] }
    throw new LinkRefused(0, 'offline')
  })
  await ask('How?')
  const { requestId } = askTurn.mock.calls[0]![0]
  expect(now()).toMatchObject({ isSending: false, refusal: null, turn: { requestId, state: 'running', progress: ['Reading the drawing'] } })
  await ask('Send again?')
  await cancelAsk()
  expect(cancelTurn).toHaveBeenCalledExactlyOnceWith(requestId)
  expect(now().turn?.state).toBe('cancelled')
  expect(askTurn).toHaveBeenCalledOnce()
})

it('keeps Stop available while a lost acknowledgement and the first read are both unresolved', async () => {
  askTurn.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  readTurn.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  await ask('How?')
  const { requestId } = askTurn.mock.calls[0]![0]
  expect(now().turn).toMatchObject({ requestId, state: 'running', unconfirmed: true })
  await ask('Again?')
  expect(askTurn).toHaveBeenCalledOnce()
  await cancelAsk()
  expect(cancelTurn).toHaveBeenCalledExactlyOnceWith(requestId)
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS * 2)
  expect(readTurn).toHaveBeenCalledOnce()
  expect(now().turn?.state).toBe('cancelled')
})

it('follows only reads after a damaged acknowledgement and recovers an answer without replaying Send', async () => {
  askTurn.mockImplementationOnce(async ({ requestId }) => {
    held = answered(requestId)
    throw new LinkRefused(500, 'not sent')
  })
  readTurn.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  await ask('How?')
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  expect(now().turn).toMatchObject({ state: 'answered', answer: 'Through an event.' })
  expect(askTurn).toHaveBeenCalledOnce()
  expect(cancelTurn).not.toHaveBeenCalled()
})

it.each(['different request', 'different revision'])('does not adopt or stop a %s while checking a lost reply', async mismatch => {
  askTurn.mockImplementationOnce(async ({ requestId }) => {
    held = mismatch === 'different request' ? running('another') : { ...running(requestId), baseRevision: 'sha256:' + 'b'.repeat(64) }
    throw new LinkRefused(0, 'offline')
  })
  await ask('How?')
  expect(readTurn).toHaveBeenCalledOnce()
  expect(now().turn).toBeNull()
  expect(now().refusal).not.toBeNull()
  await cancelAsk()
  expect(cancelTurn).not.toHaveBeenCalled()
})

it('stops the original request if its response was lost while the diagram changed', async () => {
  askTurn.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  const pending = ask('How?')
  useDiagrams.setState({ id: 'elsewhere' })
  await pending
  expect(cancelTurn).toHaveBeenCalledExactlyOnceWith(askTurn.mock.calls[0]![0].requestId)
  expect(readTurn).not.toHaveBeenCalled()
  expect(now().turn).toBeNull()
})

it('cancels the running turn by its id, and nothing the link says afterwards is shown', async () => {
  await ask('How?')
  const requestId = now().turn!.requestId
  await cancelAsk()
  expect(cancelTurn).toHaveBeenCalledWith(requestId)
  expect(now().turn).toMatchObject({ state: 'cancelled', answer: null })
  held = answered(requestId)
  readTurn.mockClear()
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS * 3)
  expect(readTurn).not.toHaveBeenCalled()
  expect(now().turn).toMatchObject({ state: 'cancelled', answer: null })
})

it('drops the turn when the link ends, and asks nothing more', async () => {
  await ask('How?')
  endAgentLink()
  expect(now()).toMatchObject({ turn: null, isOpen: false })
  readTurn.mockClear()
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS * 3)
  expect(readTurn).not.toHaveBeenCalled()
})

it('ends the turn when the link says it is gone, and keeps following one that is only silent', async () => {
  await ask('How?')
  readTurn.mockRejectedValueOnce(new LinkRefused(0, 'offline'))
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  expect(now().turn?.state).toBe('running')
  readTurn.mockRejectedValueOnce(new LinkRefused(410, 'stopped'))
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  expect(now().turn).toMatchObject({ state: 'cancelled', reason: expect.stringContaining('ended') })
  readTurn.mockClear()
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS * 3)
  expect(readTurn).not.toHaveBeenCalled()
})

it('closes with the dialog, keeping the answer for when it is opened again', async () => {
  await ask('How?')
  held = answered(now().turn!.requestId)
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  openAsk()
  expect(now().isOpen).toBe(true)
  closeAsk()
  expect(now()).toMatchObject({ isOpen: false, turn: { state: 'answered' } })
})

it.each(['before', 'after'])('marks an answer stale when an unshared edit happens %s the poll', async timing => {
  await ask('How?')
  held = answered(now().turn!.requestId)
  closeAsk()
  const edit = () => useDiagram.setState(({ model }) => ({ model: { ...model, nodes: [] } }))
  if (timing === 'before') edit()
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  if (timing === 'after') edit()
  openAsk()
  expect(now().turn).toMatchObject({ state: 'stale', answer: null })
})

it.each([new LinkRefused(409, 'not stopped'), new TypeError('offline')])('keeps polling if Stop fails (%s)', async error => {
  await ask('How?')
  cancelTurn.mockRejectedValueOnce(error)
  await cancelAsk()
  closeAsk()
  openAsk()
  expect(now().turn?.state).toBe('running')
  expect(now().refusal).toMatch(/may still/i)
  held = answered(now().turn!.requestId)
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  expect(now().turn?.state).toBe('answered')
})

it('does not claim a stop before confirmation or cancel a later request', async () => {
  await ask('How?')
  let finish!: () => void
  cancelTurn.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  const pending = cancelAsk()
  expect(now().turn?.state).toBe('running')
  held = answered(now().turn!.requestId)
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  await ask('Next?')
  finish()
  await pending
  expect(now().turn?.state).toBe('running')
  expect(askTurn).toHaveBeenCalledTimes(2)
})

it('waits for a renamed diagram to be shared before sending another question', async () => {
  useDiagrams.setState({ name: 'Renamed orders' })
  await ask('What is this diagram called?')
  expect(askTurn).not.toHaveBeenCalled()
  expect(now().refusal).toMatch(/latest changes/)
  const revision = 'sha256:' + 'b'.repeat(64)
  rememberShared(revision, useDiagram.getState().model, 'Renamed orders')
  useAgentLink.setState({ revision })
  await ask('What is this diagram called?')
  expect(askTurn).toHaveBeenCalledOnce()
  expect(askTurn.mock.calls[0]![0].baseRevision).toBe(revision)
})

it.each(['before', 'after'])('discards the old name when renamed %s the answer arrives', async timing => {
  openAsk()
  await ask('What is this diagram called?')
  held = { ...answered(now().turn!.requestId), answer: 'Orders' }
  closeAsk()
  const rename = () => useDiagrams.setState({ name: 'Renamed orders' })
  if (timing === 'before') rename()
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  if (timing === 'after') rename()
  const revision = 'sha256:' + 'b'.repeat(64)
  rememberShared(revision, useDiagram.getState().model, 'Renamed orders')
  useAgentLink.setState({ revision })
  openAsk()
  expect(now().turn).toMatchObject({ state: 'stale', answer: null })
})

it('keeps a code check bound to the selection at send time and drops its result after an edit', async () => {
  await ask('', 'code')
  const request = askTurn.mock.calls[0]![0]
  expect(request.question).toContain(request.requestId)
  expect(request.selection.edges).toEqual(['read'])
  select(['different'])
  held = answered(request.requestId)
  await vi.advanceTimersByTimeAsync(ASK_POLL_MS)
  expect(now().turn?.codeCheck).toEqual({ request: request.requestId, targets: ['read'] })
  expect(now().turn?.state).toBe('answered')
  useDiagram.setState(state => ({ model: { ...state.model, nodes: [] } }))
  expect(now().turn).toMatchObject({ state: 'stale', answer: null })
})
