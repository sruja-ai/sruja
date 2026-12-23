import { TITLE_LIMIT, directoryEntryOf, directoryText } from '../../../src/io/directoryEntry.ts'
import type { DirectoryBlock, DirectoryEntry } from '../../../src/io/directoryEntry.ts'
import { reply, type Allowed } from '../http.ts'
import type { ListedShare, ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import { signInForTeam } from './team.ts'

/*
 * The Workspace directory: an owner lists a team link in it, and a teammate searches it. Being listed changes who can
 * find a link and never who can open it.
 */

/** The most links one Workspace lists. A search reads every entry of the Workspace. */
export const DIRECTORY_LIMIT = 200
const PAGE = 20
const QUERY_LIMIT = 100
/** How many matching blocks a result names. The number of matches says how many there are. */
const MATCHES_SHOWN = 5

/** Reads the entry of a link from the diagram it has now. */
function entryNow(record: ShareRecord): DirectoryEntry {
  try {
    return directoryEntryOf(JSON.parse(record.diagramJson ?? 'null'))
  } catch {
    return directoryEntryOf(null)
  }
}

/** Counts a request against how often one person may use the directory. Returns whether it may go on. */
const mayAsk = async (env: Env, uid: string): Promise<boolean> => env.UPLOADS === undefined || (await env.UPLOADS.limit({ key: `directory:${uid}` })).success

/**
 * Shows, makes or ends the listing of a link, for its owner alone. Returns null for any other method. The sign-in is
 * checked before the link, so that someone from outside its Workspace cannot tell a link that exists from one that does not.
 */
export async function teamListing(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response | null> {
  const who = await signInForTeam(request, env, now())
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (!who.hd) return reply(403, allowed, { error: 'team' })
  if (!record || gone || record.mode !== 'team' || record.teamDomain !== who.hd) return reply(404, allowed, { error: 'none' })
  if (who.uid !== record.ownerUid) return reply(403, allowed, { error: 'word' })
  const link = record
  const records = env.RECORDS!
  const isListed = link.listedDomain === link.teamDomain

  if (request.method === 'GET') {
    const { purpose, team, blocks } = entryNow(link)
    return reply(200, allowed, { listed: isListed, title: directoryText(link.title, TITLE_LIMIT), purpose, team, blocks: blocks.map((block) => block.name) })
  }
  if (request.method === 'DELETE') {
    await records.unlist(name, link)
    return reply(204, allowed)
  }
  if (request.method === 'PUT') {
    if (!(await mayAsk(env, who.uid))) return reply(429, allowed, { error: 'often' })
    const listed = await records.list(name, link, DIRECTORY_LIMIT, new Date(now()))
    if (listed === 'full') return reply(400, allowed, { error: 'full' })
    return listed === 'ok' ? reply(200, allowed, { listed: true }) : reply(404, allowed, { error: 'none' })
  }
  return null
}

const folded = (text: string): string => text.normalize('NFKC').toLowerCase()

/** The place of an entry in the list: by title, then by id, since titles repeat. */
const placeOf = (share: ListedShare): [string, string] => [folded(share.title), share.id]
const isAfter = ([title, id]: [string, string], [lastTitle, lastId]: [string, string]): boolean => title > lastTitle || (title === lastTitle && id > lastId)

/** Reads the cursor of a page. Returns undefined when it is not one this service made. */
function readCursor(text: string): [string, string] | undefined {
  try {
    const place: unknown = JSON.parse(text)
    return Array.isArray(place) && place.length === 2 && typeof place[0] === 'string' && typeof place[1] === 'string' ? [place[0], place[1]] : undefined
  } catch {
    return undefined
  }
}

/** Searches the directory of the caller's own Workspace. The Workspace comes from the verified sign-in, never from the request. */
export async function searchDirectory(request: Request, env: Env, allowed: Allowed, now: () => number): Promise<Response> {
  const at = now()
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (!who.hd) return reply(403, allowed, { error: 'team' })
  if (!env.RECORDS) return reply(503, allowed, { error: 'setup' })
  const asked = new URL(request.url).searchParams
  const query = folded((asked.get('q') ?? '').trim())
  const team = folded((asked.get('team') ?? '').trim())
  const after = asked.has('cursor') ? readCursor(asked.get('cursor') ?? '') : null
  if (query.length > QUERY_LIMIT || team.length > QUERY_LIMIT || after === undefined) return reply(400, allowed, { error: 'word' })
  if (!(await mayAsk(env, who.uid))) return reply(429, allowed, { error: 'often' })

  const has = (text: string) => folded(text).includes(query)
  // Asked again of each record, so that an entry is never shown past what opening its link allows.
  const visible = (await env.RECORDS.listedIn(who.hd)).filter((share) => share.mode === 'team' && share.teamDomain === who.hd && share.expiresAt.getTime() > at)
  // Every team to filter by, whatever was searched for. The first spelling stands for those that differ in case.
  const teams = new Map(visible.toReversed().flatMap((share) => (share.entry.team === '' ? [] : [[folded(share.entry.team), share.entry.team]])))
  const found = visible
    .filter((share) => team === '' || folded(share.entry.team) === team)
    .flatMap((share) => {
      const matches = query === '' ? [] : share.entry.blocks.filter((block) => has(block.name))
      return query === '' || matches.length > 0 || has(share.title) || has(share.entry.team) ? [{ share, matches }] : []
    })
    .sort((one, other) => (isAfter(placeOf(one.share), placeOf(other.share)) ? 1 : -1))
  const rest = after === null ? found : found.filter(({ share }) => isAfter(placeOf(share), after))
  const page = rest.slice(0, PAGE)
  const last = page.at(-1)
  return reply(200, allowed, {
    systems: page.map(({ share, matches }) => systemRow(share, matches)),
    total: found.length,
    teams: [...teams].sort(([one], [other]) => (one > other ? 1 : -1)).map(([, name]) => name),
    ...(rest.length > PAGE && last ? { cursor: JSON.stringify(placeOf(last.share)) } : {}),
  })
}

/** What a teammate sees of one entry. Named field by field, so nothing else of the record can go out with it. */
function systemRow(share: ListedShare, matches: readonly DirectoryBlock[]) {
  return {
    id: share.id,
    title: share.title,
    purpose: share.entry.purpose,
    team: share.entry.team,
    version: share.version,
    publishedAt: share.publishedAt?.toISOString() ?? '',
    matches: matches.slice(0, MATCHES_SHOWN),
    matchCount: matches.length,
  }
}
