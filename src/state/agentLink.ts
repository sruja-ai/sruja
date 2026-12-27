import { create } from 'zustand'
import { agentSuggestionOf, type AgentSuggestion } from '../io/agentSuggestion.ts'
import { LinkRefused, type LocalLinkClient } from '../io/localLink/client.ts'
import type { Model } from '../model/types.ts'

/*
 * The link to a coding agent as the page shows it: whether it is on, and the one suggestion that
 * waits. Loaded only on a page the local link served.
 */

/** How often the page asks for a waiting suggestion. The link is on this machine, so a request is cheap. */
export const SUGGESTION_POLL_MS = 2000
/** How many requests in a row may go unanswered before the link counts as ended, and how soon the next is tried. */
const MAX_UNANSWERED = 3
const RETRY_MS = 200
/** How many shared drawings are kept to match a suggestion with the one the agent read. */
const MAX_SHARED = 50

type AgentLinkState = {
  status: 'off' | 'linked' | 'ended'
  /** The diagram the linked file opened as. Suggestions are for this one only. */
  diagramId: string | null
  suggestion: AgentSuggestion | null
  /** The drawing the agent read before it made the suggestion, or null when it is no longer known. */
  base: Model | null
  isReviewing: boolean
}

const OFF: AgentLinkState = { status: 'off', diagramId: null, suggestion: null, base: null, isReviewing: false }
export const useAgentLink = create<AgentLinkState>()(() => OFF)

let linkClient: LocalLinkClient | null = null
let pollTimer: ReturnType<typeof setTimeout> | undefined
let unanswered = 0
// A read that began before a suggestion was cleared can still carry it, so its answer is ignored.
let readTurn = 0
let isClearing = false
const sharedModels = new Map<string, Model>()

/** Remembers a drawing by the revision the link gave it. */
export function rememberShared(revision: string, model: Model): void {
  sharedModels.delete(revision)
  sharedModels.set(revision, model)
  if (sharedModels.size > MAX_SHARED) sharedModels.delete(sharedModels.keys().next().value!)
}

/** Shows the link as on and starts asking for suggestions. */
export function startAgentLink(client: LocalLinkClient, diagramId: string): void {
  endAgentLink()
  linkClient = client
  unanswered = 0
  useAgentLink.setState({ ...OFF, status: 'linked', diagramId })
  pollTimer = setTimeout(() => void readSuggestion(), SUGGESTION_POLL_MS)
}

/** Shows the link as ended. The drawing is left as it is. */
export function endAgentLink(): void {
  clearTimeout(pollTimer)
  readTurn++
  // Save uses the same client, so closing it here stops that too.
  linkClient?.close()
  linkClient = null
  sharedModels.clear()
  if (useAgentLink.getState().status === 'linked') useAgentLink.setState({ ...OFF, status: 'ended' })
}

async function readSuggestion(): Promise<void> {
  const client = linkClient
  if (!client) return
  const turn = ++readTurn
  try {
    const suggestion = agentSuggestionOf((await client.readOpen()).suggestion)
    if (client !== linkClient) return
    unanswered = 0
    if (turn === readTurn && !isClearing) showSuggestion(suggestion)
  } catch (error) {
    if (client !== linkClient) return
    const isEnded = error instanceof LinkRefused && (error.status === 401 || error.status === 410)
    if (isEnded || ++unanswered >= MAX_UNANSWERED) return endAgentLink()
  }
  pollTimer = setTimeout(() => void readSuggestion(), unanswered ? RETRY_MS : SUGGESTION_POLL_MS)
}

function showSuggestion(suggestion: AgentSuggestion | null): void {
  const shown = useAgentLink.getState().suggestion
  // The same suggestion comes back on every read. Keeping the first object leaves an open review alone.
  if (JSON.stringify(shown) === JSON.stringify(suggestion)) return
  useAgentLink.setState({ suggestion, base: suggestion ? (sharedModels.get(suggestion.baseRevision) ?? null) : null, ...(suggestion ? {} : { isReviewing: false }) })
}

/** Clears the suggestion after it was accepted or discarded, so the agent can make another. */
export async function clearSuggestion(): Promise<void> {
  const { suggestion } = useAgentLink.getState()
  if (!suggestion || !linkClient) return
  const client = linkClient
  isClearing = true
  useAgentLink.setState({ suggestion: null, base: null, isReviewing: false })
  try {
    await client.clearSuggestion(suggestion.baseRevision)
  } catch {
    // The next read shows the suggestion again, or shows that the link has ended.
  }
  isClearing = false
  readTurn++
}

/** Ends the agent's access now. Throws when the link did not confirm it, because the agent may still have access then. */
export async function stopAgentLink(): Promise<void> {
  const client = linkClient
  if (!client) return
  try {
    await client.stop()
  } catch (error) {
    // The link says it was already stopped.
    if (!(error instanceof LinkRefused) || (error.status !== 401 && error.status !== 410)) throw error
  }
  endAgentLink()
}
