import type { TeamsFinishOutcome } from './linkTeams.ts'
import { SHARE_ID } from './shareProtocol.ts'

export type TeamsFinishPurpose = 'connect' | 'bind'

export type TeamsFinishHandoff = {
  purpose: TeamsFinishPurpose
  link: string
  code: string
  state: string
}

const TEAMS_STATE_SHAPE = /^([A-Za-z0-9_-]{16})\.(c|b)\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const CODE_LIMIT = 2048

/**
 * Reads a Teams callback handoff from the URL fragment alone (`#teams-finish=1&...` or `#teams-bind-finish=1&...`),
 * or returns null if absent or malformed so nothing is sent to the service.
 */
export function teamsFinishIn(hash: string): TeamsFinishHandoff | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  const isConnect = asked.get('teams-finish') === '1'
  const isBind = asked.get('teams-bind-finish') === '1'
  if (isConnect === isBind) return null
  const purpose: TeamsFinishPurpose = isConnect ? 'connect' : 'bind'
  const link = asked.get('link')
  const code = asked.get('code')
  const state = asked.get('state')
  if (!link || !SHARE_ID.test(link) || !code || code.length > CODE_LIMIT || !state) return null
  const matched = TEAMS_STATE_SHAPE.exec(state)
  if (!matched || matched[1] !== link || matched[2] !== (isConnect ? 'c' : 'b')) return null
  return { purpose, link, code, state }
}

/**
 * Finishes the Teams connect or account link the address carries, and returns what came of it, or null where it carries none.
 * Calls `clear` first, so the code stays in no history and a reload finishes nothing twice.
 */
export async function followTeamsFinish(hash: string, clear: () => void): Promise<TeamsFinishOutcome | null> {
  const handoff = teamsFinishIn(hash)
  if (!handoff) return null
  clear()
  const teams = await import('./linkTeams.ts').catch(() => null)
  return teams ? teams.completeTeamsHandoff(handoff) : { kind: 'refused', purpose: handoff.purpose, reason: 'no-answer' }
}
