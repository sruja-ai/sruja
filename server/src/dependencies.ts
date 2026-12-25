import { SHARE_ID } from '../../src/io/shareProtocol.ts'
import { fieldsOf, isServiceTarget, listOf, modelsOf } from '../../src/io/directoryEntry.ts'

/*
 * Which published systems the blocks of a listed team link point at. `dependants.ts` asks it the other way round.
 *
 * The ids are the array `dependsOn` on the link's own doc, written with its directory listing in the same transaction.
 * So they always belong to the version that is published, and go when the link stops, expires or is unlisted. Firestore
 * indexes the array by itself, one entry for each id, so the query reads only the links that point at the system.
 */

/** The most systems recorded for one link: as many as the blocks its directory entry can name. */
export const DEPENDENCY_LIMIT = 300

/** A text in `dependsOn`. The Workspace is part of it, so links of other Workspaces are never read, or paid for. */
export const dependencyKey = (domain: string, id: string): string => `${domain}/${id}`

/**
 * Returns the ids of the team links that the blocks of a published diagram or bundle point at, each once. It takes the
 * entries the app takes: the first of each block that is in the diagram and is not a group or a note.
 */
export function linkedSystemIdsOf(published: unknown): string[] {
  const ids = modelsOf(published).flatMap(({ model }) => {
    const { nodes, linkedSystems } = fieldsOf(model)
    const free = new Set(listOf(nodes).filter((node) => node.type !== 'group' && node.type !== 'note').map((node) => node.id))
    return listOf(linkedSystems).flatMap(({ block, link, target }) => (typeof block === 'string' && typeof link === 'string' && SHARE_ID.test(link) && (target === undefined || isServiceTarget(target)) && free.delete(block) ? [link] : []))
  })
  return [...new Set(ids)].slice(0, DEPENDENCY_LIMIT)
}

/** The fields that record what a listed link points at. Empty when it points at nothing. `team` is kept too, since the whole directory entry would be far more to read. */
export function dependencyFields(domain: unknown, published: unknown, team: string): Record<string, unknown> {
  const ids = linkedSystemIdsOf(published)
  return ids.length === 0 ? {} : { dependsOn: ids.map((id) => dependencyKey(String(domain), id)), dependsOnTeam: team }
}
