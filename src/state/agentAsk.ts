import { codeQuestion, type CodeCheck } from '../io/codeCheck.ts'
import { create } from 'zustand'
import type { AskTurn } from '../io/agentAsk.ts'
import { askScope } from '../io/askScope.ts'
import { LinkRefused } from '../io/localLink/client.ts'
import { agentLinkClient, sharedDrawingIs, useAgentLink } from './agentLink.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * The one question the person sends from the page to the link's client: whether the Ask is open,
 * and the turn that came of the last one, kept with the diagram it was asked of. Nothing is sent
 * by selecting or dragging: only `ask`, on the person's Send. One turn at a time, and never a
 * retry: a repeat of the same send is refused by the link, and a settled turn is not sent again.
 */

/** How often the page reads a running turn. The link is on this machine, so a request is cheap. */
export const ASK_POLL_MS = 1000

/** The turn with the diagram it was asked of, so it is shown only there. */
export type AskedTurn = AskTurn & { diagramId: string; codeCheck?: CodeCheck; unconfirmed?: true }

type AgentAskState = {
  isOpen: boolean
  turn: AskedTurn | null
  /** Why the last send or stop could not be confirmed. */
  refusal: string | null
  /** A send is on its way to the link. */
  isSending: boolean
}

const EMPTY: AgentAskState = { isOpen: false, turn: null, refusal: null, isSending: false }
export const useAgentAsk = create<AgentAskState>()(() => EMPTY)

let pollTimer: ReturnType<typeof setTimeout> | undefined
// A read that began before the turn was cancelled or the link ended can still carry the old turn, so it is ignored.
let readTurn = 0

function stopPolling(): void {
  clearTimeout(pollTimer)
  readTurn++
}

/** Keep a Stop warning visible while the question is still running. */
export function openAsk(): void {
  useAgentAsk.setState(({ turn, refusal }) => ({ isOpen: true, refusal: turn?.state === 'running' ? refusal : null }))
}

/** Closes the Ask. A running turn goes on, and its answer is here when it is opened again. */
export function closeAsk(): void {
  useAgentAsk.setState({ isOpen: false })
}

function follows(): void {
  clearTimeout(pollTimer)
  pollTimer = setTimeout(() => void read(), ASK_POLL_MS)
}

// Local edits can precede the next share, even after the link has already answered.
function checkedTurn(turn: AskedTurn): AskedTurn {
  if (turn.state !== 'answered' && turn.state !== 'proposed') return turn
  if (sharedDrawingIs(turn.baseRevision, useDiagram.getState().model, useDiagrams.getState().name)) return turn
  return { ...turn, state: 'stale', answer: null, reason: 'Ask again from the current drawing.' }
}

function recheckAnswer(): void {
  const { turn } = useAgentAsk.getState()
  if (!turn) return
  const checked = checkedTurn(turn)
  if (checked !== turn) useAgentAsk.setState({ turn: checked })
}

useDiagram.subscribe((state, before) => {
  if (state.model !== before.model) recheckAnswer()
})

async function read(): Promise<void> {
  const client = agentLinkClient()
  const { turn } = useAgentAsk.getState()
  if (!client || !turn || turn.state !== 'running') return
  const at = ++readTurn
  try {
    const held = await client.readTurn()
    // The turn may have been cancelled or the link ended while the read was on its way.
    if (at !== readTurn || useAgentAsk.getState().turn?.requestId !== turn.requestId) return
    if (held === null || held.requestId !== turn.requestId || held.baseRevision !== turn.baseRevision) {
      if (turn.unconfirmed) {
        useAgentAsk.setState({ turn: null, refusal: 'The link could not confirm this question. It was not sent again.' })
        return
      }
      return endTurn('The link no longer holds this question.')
    }
    useAgentAsk.setState({ turn: checkedTurn({ ...held, diagramId: turn.diagramId, codeCheck: turn.codeCheck }), ...(held.state !== 'running' && { refusal: null }) })
    if (held.state === 'running') return follows()
  } catch (error) {
    if (at !== readTurn) return
    // A link that is silent is still tried, as the suggestion read is; one that is gone ends the turn.
    if (error instanceof LinkRefused && (error.status === 401 || error.status === 410)) return endTurn('The link to your coding agent ended before it answered.')
    return follows()
  }
}

/** Ends the running turn on the page, with a reason, and reads no more of it. */
function endTurn(reason: string): void {
  stopPolling()
  const { turn } = useAgentAsk.getState()
  if (turn?.state === 'running') useAgentAsk.setState({ turn: { ...turn, state: 'cancelled', reason }, refusal: null })
}

/**
 * Sends one question to the link's client, bound to the diagram on screen, what is picked, the
 * revision the link last gave and the bound decisions the picked connections contradict. Sends
 * nothing while a turn runs or a send is on its way, and says why in `refusal` when the link does
 * not take it. Then follows the turn until it settles.
 */
export async function ask(question: string, mode?: 'code'): Promise<void> {
  const { turn, isSending } = useAgentAsk.getState()
  if (isSending || turn?.state === 'running') return
  const client = agentLinkClient()
  const link = useAgentLink.getState()
  const selection = useUi.getState().selected
  const refuse = (refusal: string) => useAgentAsk.setState({ refusal, isSending: false })
  // The command was started without --ask, or has not said yet: there is nothing to send to.
  if (!client || link.client === null) return refuse('Ask is not available on this link. Start the command with --ask codex to use it.')
  if (link.diagramId === null || link.revision === null) return refuse('Nothing is shared with your coding agent yet. Open the linked diagram and allow it first.')
  if (selection.nodes.length + selection.edges.length === 0) return refuse('Select a block or connection first, then ask about it.')
  if (!link.isAllowed || link.status !== 'linked' || useDiagrams.getState().id !== link.diagramId) return refuse('Open the linked diagram before asking.')
  if (!sharedDrawingIs(link.revision, useDiagram.getState().model, useDiagrams.getState().name)) return refuse('Wait for the link to receive your latest changes, then send again.')
  const ticket = ++generation
  const requestId = crypto.randomUUID()
  const codeCheck = mode === 'code' ? { request: requestId, targets: [...selection.nodes, ...selection.edges] } : undefined
  if (codeCheck) question = codeQuestion(requestId, true)
  // What the dialog said would leave: the bindings of the picked connections, read from the drawing the link has.
  const { violated } = askScope(useDiagram.getState().model, selection)
  useAgentAsk.setState({ isSending: true, refusal: null })
  let unconfirmed = false
  try {
    await client.askTurn({ requestId, question, baseRevision: link.revision, selection, violated })
  } catch (error) {
    // A refusal is final. A missing or unreadable reply can follow a billable start.
    if (error instanceof LinkRefused && error.status >= 400 && error.status < 500) {
      if (ticket === generation) refuse(error.reason ?? 'The link did not take the question.')
      return
    }
    unconfirmed = true
  }
  if (ticket !== generation) {
    if (client === agentLinkClient()) void client.cancelTurn(requestId).catch(() => {})
    return
  }
  useAgentAsk.setState({
    isSending: false,
    turn: {
      requestId, baseRevision: link.revision, diagramId: link.diagramId,
      state: 'running', progress: [], answer: null, reason: null, usage: null,
      ...(codeCheck && { codeCheck }),
      ...(unconfirmed && { unconfirmed: true }),
    },
  })
  // Make Stop available before the read. Only read the original request, never send it again.
  if (unconfirmed) return read()
  follows()
}

/** Keep polling until the link confirms cancellation or reports the actual outcome. */
export async function cancelAsk(): Promise<void> {
  const { turn } = useAgentAsk.getState()
  const client = agentLinkClient()
  if (!turn || turn.state !== 'running' || !client) return
  const stillRunning = () => {
    const current = useAgentAsk.getState().turn
    return current?.requestId === turn.requestId && current.state === 'running'
  }
  try {
    await client.cancelTurn(turn.requestId)
    if (stillRunning()) endTurn('You stopped this question.')
  } catch {
    if (stillRunning()) useAgentAsk.setState({ refusal: 'Could not confirm Stop. This question may still be running and incurring charges. Try Stop again.' })
  }
}

let generation = 0
function resetAsk() {
  generation++
  stopPolling()
  useAgentAsk.setState({ ...EMPTY })
}

// An outstanding send, read or answer belongs to the original view, even after a quick round trip.
useDiagrams.subscribe((state, before) => {
  if (state.id === before.id) {
    if (state.name !== before.name) recheckAnswer()
    return
  }
  void cancelAsk()
  resetAsk()
})

// The link ending takes the turn with it: nothing can come of it, and nothing of it is left on another diagram.
useAgentLink.subscribe((state, before) => {
  if ((state.status === 'ended' || state.status === 'off') && before.status !== state.status) {
    resetAsk()
  }
})
