import { isBag as isRecord, isNumber, isText } from '../model/guards.ts'
import { SHARE_ID } from '../io/shareProtocol.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'

/*
 * What this browser remembers of the team links it is on: for each diagram, the team link it was made from or opened
 * through, and for each link it published, the version it last sent. With the first a sheet can tell its own link from
 * a copy of someone else's; with the second an owner publishes the next version on the one they last sent, and is told
 * rather than silently lost when another publish got there first. None of it is in a diagram's file, and none of it
 * goes to the service.
 */

/** Where the diagram-to-link origins of this browser are kept, beside the links it made and apart from the diagrams. */
export const ORIGINS_KEY = 'sruja:origins'

/** Where the record of each team link's last publish from this browser is kept. */
export const TEAM_LINKS_KEY = 'sruja:teamLinks'

/** The team link a diagram came from, and how far it had come when this page last saw it. */
export type Origin = { share: string; version: number }

/** What this browser knew when it last published a team link: the version it sent, and the drawing as it was sent. */
export type TeamLinkRecord = {
  version: number
  note: string
  summary: string
  /** The whole linked bundle as it went out, so the next publish can be said as a change from it. */
  diagramJson: string
  publishedAt: string
}

/** The team link a diagram came from, or null where none was or what was kept is not whole. */
export function originOf(diagramId: string, storage: StorageLike = pageStorage()): Origin | null {
  return read<Origin>(ORIGINS_KEY, storage, wholeOrigin)[diagramId] ?? null
}

/** Remembers the team link a diagram came from, in place of any it had. */
export function setOrigin(diagramId: string, origin: Origin, storage: StorageLike = pageStorage()): void {
  write(ORIGINS_KEY, storage, { ...read<Origin>(ORIGINS_KEY, storage, wholeOrigin), [diagramId]: origin })
}

/** Forgets the team link a diagram came from. The link itself is left where it is: that is the service's to stop. */
export function forgetOrigin(diagramId: string, storage: StorageLike = pageStorage()): void {
  const book = read<Origin>(ORIGINS_KEY, storage, wholeOrigin)
  delete book[diagramId]
  write(ORIGINS_KEY, storage, book)
}

/** What this browser knew when it last published this team link, or null where it never did or what is kept is not whole. */
export function teamLinkRecordOf(shareId: string, storage: StorageLike = pageStorage()): TeamLinkRecord | null {
  return read<TeamLinkRecord>(TEAM_LINKS_KEY, storage, wholeRecord)[shareId] ?? null
}

/** Remembers a publish of a team link, in place of any record of it this browser had. */
export function setTeamLinkRecord(shareId: string, record: TeamLinkRecord, storage: StorageLike = pageStorage()): void {
  write(TEAM_LINKS_KEY, storage, { ...read<TeamLinkRecord>(TEAM_LINKS_KEY, storage, wholeRecord), [shareId]: record })
}

/** Reads a map from the storage. Anything it cannot make sense of is left out, one entry at a time. */
function read<T>(key: string, storage: StorageLike, whole: (value: Record<string, unknown>) => boolean): Record<string, T> {
  let parsed: unknown
  try {
    parsed = JSON.parse(storage.getItem(key) ?? '{}')
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  // What is kept is read back without being trusted, as a file is: one entry that is not whole takes nothing from the rest.
  return Object.fromEntries(Object.entries(parsed).flatMap(([name, value]) => (isRecord(value) && whole(value) ? [[name, value as T]] : [])))
}

/** Keeps a map in the storage, quietly going without where the browser will not take it. */
function write(key: string, storage: StorageLike, book: Record<string, unknown>): void {
  try {
    storage.setItem(key, JSON.stringify(book))
  } catch {
    // The memory is not worth a broken page: the sheet goes on without it.
  }
}

/** Whether what is kept of an origin is one. */
function wholeOrigin(value: Record<string, unknown>): boolean {
  return isText(value.share) && SHARE_ID.test(value.share) && isNumber(value.version) && Number.isInteger(value.version) && value.version >= 1
}

/** Whether what is kept of a record is one. The drawing it kept must still read: one that cannot is no base to publish from. */
function wholeRecord(value: Record<string, unknown>): boolean {
  if (!(isNumber(value.version) && Number.isInteger(value.version) && value.version >= 1 && isText(value.note) && isText(value.summary) && isText(value.diagramJson) && isText(value.publishedAt))) {
    return false
  }
  try {
    JSON.parse(value.diagramJson)
  } catch {
    return false
  }
  return true
}
