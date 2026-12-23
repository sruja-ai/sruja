import { isNumber, isRecord, isText } from '../model/guards.ts'
import type { DirectoryBlock } from './directoryEntry.ts'
import { SHARE_ID, sharePath } from './shareProtocol.ts'
import { WAIT_ASK, askShareServiceFor, readRefusal } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

/*
 * The app's side of the Workspace directory: a list of the team links their owners chose to show to their Workspace.
 * The service works out the Workspace from the sign-in, so a request never names one.
 */

/** Whether a link is listed, and what the directory shows of it. */
export type DirectoryListing = { listed: boolean; title: string; purpose: string; team: string; blocks: string[] }

/** A system found in the directory, with the blocks whose names matched. `matchCount` counts the ones left out as well. */
export type DirectorySystem = { id: string; title: string; purpose: string; team: string; version: number; publishedAt: string; matches: DirectoryBlock[]; matchCount: number }

/** What to look for: words in a title, team or block name, and one team to keep to. Empty finds everything. */
export type DirectoryQuery = { words: string; team: string }

/** One page of results. `teams` are all there are to filter by. `cursor` asks for the next page, and is left out on the last one. */
export type DirectoryPage = { systems: DirectorySystem[]; total: number; teams: string[]; cursor?: string }

/** Sends one directory request and returns the fields of its answer, or why there is none. */
async function askDirectory(path: string, method: 'GET' | 'PUT' | 'DELETE', idToken: string): Promise<Reply<Record<string, unknown>>> {
  const response = await askShareServiceFor(path, { method, headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  if (response.status === 204) return { ok: true, value: {} }
  const said: unknown = await response.json().catch(() => null)
  return isRecord(said) ? { ok: true, value: said } : { ok: false, reason: 'bad-answer' }
}

/** Reads whether a link is listed, and what the directory shows of it. Refused for anyone but its owner. */
export async function fetchDirectoryListing(id: string, idToken: string): Promise<Reply<DirectoryListing>> {
  const answer = await askDirectory(`${sharePath(id)}/listing`, 'GET', idToken)
  if (!answer.ok) return answer
  const { listed, title, purpose, team, blocks } = answer.value
  if (typeof listed !== 'boolean' || !Array.isArray(blocks)) return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { listed, title: textOf(title), purpose: textOf(purpose), team: textOf(team), blocks: blocks.filter(isText) } }
}

/** Lists a link in the directory of its Workspace, or takes it out. Who can open the link stays the same. */
export async function setDirectoryListed(id: string, isListed: boolean, idToken: string): Promise<Reply<undefined>> {
  const answer = await askDirectory(`${sharePath(id)}/listing`, isListed ? 'PUT' : 'DELETE', idToken)
  return answer.ok ? { ok: true, value: undefined } : answer
}

/** Finds the listed systems of the caller's Workspace, one page at a time. */
export async function searchWorkspaceDirectory({ words, team }: DirectoryQuery, cursor: string | null, idToken: string): Promise<Reply<DirectoryPage>> {
  const asked = new URLSearchParams({ q: words, ...(team === '' ? {} : { team }), ...(cursor === null ? {} : { cursor }) })
  const answer = await askDirectory(`/directory?${asked}`, 'GET', idToken)
  if (!answer.ok) return answer
  const { systems, total, teams, cursor: next } = answer.value
  if (!Array.isArray(systems) || !isNumber(total)) return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { systems: systems.flatMap(readSystem), total, teams: Array.isArray(teams) ? teams.filter(isText) : [], ...(isText(next) ? { cursor: next } : {}) } }
}

const textOf = (value: unknown): string => (isText(value) ? value : '')

/** Reads one result. Returns nothing for one without the id its link needs. */
function readSystem(value: unknown): DirectorySystem[] {
  if (!isRecord(value) || !isText(value.id) || !SHARE_ID.test(value.id)) return []
  const matches = Array.isArray(value.matches) ? value.matches.flatMap(readMatch) : []
  return [
    {
      id: value.id,
      title: textOf(value.title),
      purpose: textOf(value.purpose),
      team: textOf(value.team),
      version: isNumber(value.version) ? value.version : 1,
      publishedAt: textOf(value.publishedAt),
      matches,
      matchCount: isNumber(value.matchCount) ? value.matchCount : matches.length,
    },
  ]
}

function readMatch(value: unknown): DirectoryBlock[] {
  if (!isRecord(value) || !isText(value.block) || !isText(value.name)) return []
  return [{ block: value.block, name: value.name, ...(isText(value.diagram) ? { diagram: value.diagram } : {}), ...(isText(value.diagramName) ? { diagramName: value.diagramName } : {}) }]
}
