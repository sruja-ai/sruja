import { TITLE_LIMIT, directoryText } from '../../../src/io/directoryEntry.ts'
import { reply, type Allowed } from '../http.ts'
import type { Dependant, ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import { isAfter, mayAsk, placeOf } from './directory.ts'
import { mayOpen } from './reader.ts'
import { signInForTeam } from './team.ts'

/**
 * Returns the systems whose published version points at this one, by title. Only systems listed in the Workspace
 * directory take part, at both ends, and only direct neighbours.
 *
 * Nothing in the answer tells of a system the caller cannot open. One asked for is answered like a link that does not
 * exist, and one that points here is left out without a count or a sign that there are more.
 */
export async function teamDependants(request: Request, env: Env, record: ShareRecord | null, allowed: Allowed, at: number): Promise<Response> {
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (!who.hd) return reply(403, allowed, { error: 'team' })
  if (!env.RECORDS) return reply(503, allowed, { error: 'setup' })
  // Counted before the link is looked at, so that this refusal says nothing about it either.
  if (!(await mayAsk(env, who.uid))) return reply(429, allowed, { error: 'often' })
  if (!record || !(await mayOpen(env.RECORDS, record, who, at))) return reply(404, allowed, { error: 'none' })
  if (record.listedDomain !== who.hd) return reply(200, allowed, { systems: [] })

  const visible: Dependant[] = []
  for (const link of await env.RECORDS.dependantsOf(record.id, who.hd)) {
    // One published before this link was made pointed at an earlier link with the same id.
    const isForThisLink = link.publishedAt !== undefined && link.publishedAt >= record.createdAt
    if (link.id !== record.id && isForThisLink && (await mayOpen(env.RECORDS, link, who, at))) visible.push(link)
  }
  return reply(200, allowed, { systems: visible.map(dependantRow).sort((one, other) => (isAfter(placeOf(one), placeOf(other)) ? 1 : -1)) })
}

/** What a teammate sees of one system. Named field by field, so nothing else of the record can go out with it. */
const dependantRow = ({ id, title, team, version, publishedAt }: Dependant) => ({
  id,
  title: directoryText(title, TITLE_LIMIT),
  team,
  version: version ?? 1,
  publishedAt: publishedAt?.toISOString() ?? '',
})
