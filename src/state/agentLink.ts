import { create } from 'zustand'
import { agentSuggestionOf, type AgentSuggestion } from '../io/agentSuggestion.ts'
import { askClientOf } from '../io/agentAsk.ts'
import type { AskClientInfo } from '../io/agentAsk.ts'
import { LinkRefused, type LocalLinkClient } from '../io/localLink/client.ts'
import type { Model } from '../model/types.ts'

/*
 * The link to a coding agent as the page shows it: whether it is on, and the one suggestion that
 * waits. Loaded only on a page the local link served.
 */

/** How often the page asks for a waiting suggestion. The link is on this machine, so a request is cheap. */
export const SUGGESTION_POLL_MS = 2000
/** How many reads in a row may go unanswered before the page says so, and how soon the next is tried. */
const MAX_UNANSWERED = 3
const RETRY_MS = 200
/** How many shared drawings are kept to match a suggestion with the one the agent read. */
const MAX_SHARED = 50

type AgentLinkState = {
  /** `silent` is a link that does not answer for now. It is still tried, and saving works again as soon as it answers. */
  status: 'off' | 'linked' | 'silent' | 'ended'
  /** Whether the person let the agent see the diagram. Nothing is shared before. */
  isAllowed: boolean
  /** False when the person stopped a link that did not confirm it, so the agent may still read what was shared last. */
  isStopConfirmed: boolean
  /** The command has not confirmed that it stopped sharing the previous drawing. */
  withdrawalPending: boolean
  /** The name of the linked file. */
  fileName: string
  /** The diagram the linked file opened as. Suggestions are for this one only. */
  diagramId: string | null
  suggestion: AgentSuggestion | null
  /** The drawing the agent read before it made the suggestion, or null when it is no longer known. */
  base: Model | null
  isReviewing: boolean
  /** The client of an Ask, as the link names it, or null when the link was started without one. */
  client: AskClientInfo | null
  /** The revision the link last gave the shared drawing, or null while nothing is shared. */
  revision: string | null
}

const OFF: AgentLinkState = { status: 'off', isAllowed: false, isStopConfirmed: true, withdrawalPending: false, fileName: '', diagramId: null, suggestion: null, base: null, isReviewing: false, client: null, revision: null }
export const useAgentLink = create<AgentLinkState>()(() => OFF)

let linkClient: LocalLinkClient | null = null
let pollTimer: ReturnType<typeof setTimeout> | undefined
let unanswered = 0
// A read that began before a suggestion was cleared can still carry it, so its answer is ignored.
let readTurn = 0
let isClearing = false
// A revision can have several successive suggestions, even with identical contents.
let unclearedId: string | undefined
const sharedModels = new Map<string, { model: Model; name: string }>()

export function sharedDrawingIs(revision: string, model: Model, name: string): boolean {
  const shared = sharedModels.get(revision)
  return shared?.model === model && shared.name === name
}

/** Remembers a drawing by the revision the link gave it. */
export function rememberShared(revision: string, model: Model, name: string): void {
  sharedModels.delete(revision)
  sharedModels.set(revision, { model, name })
  if (sharedModels.size > MAX_SHARED) sharedModels.delete(sharedModels.keys().next().value!)
}

/** Shows the link as on and starts asking for suggestions. */
export function startAgentLink(client: LocalLinkClient, diagramId: string, fileName: string): void {
  endAgentLink()
  linkClient = client
  unanswered = 0
  useAgentLink.setState({ ...OFF, status: 'linked', diagramId, fileName })
  globalThis.addEventListener?.('pagehide', leaveLink)
  pollTimer = setTimeout(() => void readSuggestion(), SUGGESTION_POLL_MS)
}

/** Lets the agent see the diagram from now on, until the link ends. */
export const allowSharing = (): void => useAgentLink.setState({ isAllowed: true })

/** The page's client of the link, while there is one, for an Ask that goes through the same secret. */
export function agentLinkClient(): LocalLinkClient | null {
  return linkClient
}

/** Tells the link that the page is closing, so the agent can no longer read what was shared. */
const leaveLink = (): void => linkClient?.leave()

/** Shows the link as ended. The drawing is left as it is. */
export function endAgentLink(isStopConfirmed = true): void {
  clearTimeout(pollTimer)
  readTurn++
  // Save uses the same client, so closing it here stops that too.
  linkClient?.close()
  globalThis.removeEventListener?.('pagehide', leaveLink)
  linkClient = null
  sharedModels.clear()
  isClearing = false
  unclearedId = undefined
  if (['linked', 'silent'].includes(useAgentLink.getState().status)) useAgentLink.setState({ ...OFF, status: 'ended', isStopConfirmed })
}

async function readSuggestion(): Promise<void> {
  const client = linkClient
  if (!client) return
  const turn = ++readTurn
  try {
    const answer = await client.readOpen()
    const suggestion = agentSuggestionOf(answer.suggestion)
    if (client !== linkClient) return
    unanswered = 0
    if (useAgentLink.getState().status === 'silent') useAgentLink.setState({ status: 'linked' })
    // What the link holds is read on every ask, so the page knows whether an Ask may be sent and against which revision.
    const askClient = askClientOf(answer.client)
    const { client: known, revision: knownRevision } = useAgentLink.getState()
    const isSameClient = askClient?.name === known?.name && askClient?.access === known?.access
    if (!isSameClient || answer.revision !== knownRevision) useAgentLink.setState({ client: askClient, revision: answer.revision })
    if (turn === readTurn && !isClearing) {
      if (suggestion?.suggestionId !== undefined && suggestion.suggestionId === unclearedId) await sendClear(client, suggestion)
      else {
        unclearedId = undefined
        showSuggestion(suggestion)
      }
    }
  } catch (error) {
    if (client !== linkClient) return
    const isEnded = error instanceof LinkRefused && (error.status === 401 || error.status === 410)
    if (isEnded) return endAgentLink()
    if (++unanswered >= MAX_UNANSWERED) useAgentLink.setState({ status: 'silent' })
  }
  if (client !== linkClient) return
  pollTimer = setTimeout(() => void readSuggestion(), unanswered > 0 && unanswered < MAX_UNANSWERED ? RETRY_MS : SUGGESTION_POLL_MS)
}

function showSuggestion(suggestion: AgentSuggestion | null): void {
  const shown = useAgentLink.getState().suggestion
  // The same suggestion comes back on every read. Keeping the first object leaves an open review alone.
  if (JSON.stringify(shown) === JSON.stringify(suggestion)) return
  useAgentLink.setState({ suggestion, base: suggestion ? (sharedModels.get(suggestion.baseRevision)?.model ?? null) : null, ...(suggestion ? {} : { isReviewing: false }) })
}

/** Clears the suggestion after it was accepted or discarded, so the agent can make another. */
export async function clearSuggestion(): Promise<void> {
  const { suggestion } = useAgentLink.getState()
  if (!suggestion || !linkClient) return
  useAgentLink.setState({ suggestion: null, base: null, isReviewing: false })
  await sendClear(linkClient, suggestion)
}

/** Asks the link to clear a settled suggestion. When it does not answer, the next read that still carries the suggestion asks again. */
async function sendClear(client: LocalLinkClient, suggestion: AgentSuggestion): Promise<void> {
  isClearing = true
  unclearedId = undefined
  try {
    await client.clearSuggestion(suggestion.baseRevision, suggestion.suggestionId)
  } catch {
    // On older links there is no id. Show the next suggestion instead of risking a second discard.
    if (client === linkClient) unclearedId = suggestion.suggestionId
  }
  if (client !== linkClient) return
  isClearing = false
  readTurn++
}

/** Ends the link. When the command does not confirm it, the page still lets go, and says that the agent may read what was shared last. */
export async function stopAgentLink(): Promise<void> {
  const client = linkClient
  if (!client) return
  let isConfirmed = true
  try {
    await client.stop()
  } catch (error) {
    // 401 and 410 say the link was already stopped, or that the command is no longer there.
    isConfirmed = error instanceof LinkRefused && (error.status === 401 || error.status === 410)
  }
  if (client === linkClient) endAgentLink(isConfirmed)
}
