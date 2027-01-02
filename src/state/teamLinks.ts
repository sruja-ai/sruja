import type { Landing } from '../io/compare.ts'
import { isRecord, isNumber, isText } from '../model/guards.ts'
import { isLinkMadeAt } from '../io/shareAddress.ts'
import { SHARE_ID } from '../io/shareProtocol.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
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

/** Where each origin is bound to the link instance it came from, by the link's `linkMadeAt`. */
export const ORIGIN_MADE_KEY = 'sruja:originMadeAt'

/** Where the record of each team link's last publish from this browser is kept. */
export const TEAM_LINKS_KEY = 'sruja:teamLinks'

/** Where this browser remembers diagrams that arrived through an ordinary share link, so what a link leaves out can be said where the copy is read. */
export const LINK_ORIGINS_KEY = 'sruja:linkOrigins'

const linkListeners = new Set<() => void>()
let linkRevision = 0

/**
 * The diagrams whose origin this page wrote without being told the link's making, by opening its latest version or
 * publishing to it. The name was this page's own doing moments before, so the link instance the service names at the
 * first reading of that link is bound to the diagram. Nothing of the kind lives past a reload, where only a binding counts.
 */
const unboundHere = new Set<string>()

export function subscribeTeamLinks(listener: () => void): () => void {
  linkListeners.add(listener)
  return () => { linkListeners.delete(listener) }
}

export const teamLinkRevision = (): number => linkRevision

function teamLinksChanged(): void {
  linkRevision++
  for (const listener of linkListeners) listener()
}

/** The team link a diagram came from, and how far it had come when this page last saw it. */
export type Origin = { share: string; version: number }

/** What this browser knew when it last published a team link: the version it sent, and the drawing as it was sent. */
export type TeamLinkRecord = {
  version: number
  note: string
  summary: string
  /** Where the newest published version changed, so a sheet or notice can land there. */
  landing?: Landing
  /** The whole linked bundle as it went out, so the next publish can be said as a change from it. */
  diagramJson: string
  /** Whether the publish carried the evidence. Unknown where an older release made the record, or it was read back from the service. */
  includesEvidence?: boolean
  publishedAt: string
  /** The title the publish went out under, and the lifetime it was given — so a reopened sheet sends them again, not a blank. */
  title: string
  days: 30 | 90 | 365
  /** The signed-in account the publish went out from. Left out by an older release's record, which stays this browser's own. */
  publisherUid?: string
}

/** The team link a diagram came from, or null where none was or what was kept is not whole. */
export function originOf(diagramId: string, storage: StorageLike = pageStorage()): Origin | null {
  return read<Origin>(ORIGINS_KEY, storage, wholeOrigin)[diagramId] ?? null
}

/** Remembers the team link a diagram came from, in place of any it had. Its link instance is not yet known to this page unless it is bound. */
export function setOrigin(diagramId: string, origin: Origin, storage: StorageLike = pageStorage()): void {
  const origins = read(ORIGINS_KEY, storage, wholeOrigin)
  if (origins[diagramId] && origins[diagramId].share !== origin.share) clearBinding(diagramId, storage)
  write(ORIGINS_KEY, storage, { ...origins, [diagramId]: origin })
  unboundHere.add(diagramId)
  teamLinksChanged()
}

/** Forgets the team link a diagram came from. The link itself is left where it is: that is the service's to stop. */
export function forgetOrigin(diagramId: string, storage: StorageLike = pageStorage()): void {
  const book = read<Origin>(ORIGINS_KEY, storage, wholeOrigin)
  delete book[diagramId]
  write(ORIGINS_KEY, storage, book)
  clearBinding(diagramId, storage)
  unboundHere.delete(diagramId)
  teamLinksChanged()
}

/**
 * Whether the diagram's origin can be relied on in this page as to which link it means: the diagram is bound to the link
 * instance it came from, or this page wrote the origin and the first reading of that link binds it. False where neither
 * holds, as after a reload for an origin that was never bound.
 */
export function originTrustedHere(diagramId: string, storage: StorageLike = pageStorage()): boolean {
  return originMadeAtOf(diagramId, storage) !== null || unboundHere.has(diagramId)
}

/**
 * The `linkMadeAt` of the link instance the diagram's origin was bound to, or null where none is kept. A share name can be
 * given to a new link once the old one is stopped, so a copy is bound to the instance it was opened from or published to,
 * at that moment; where no binding is kept, nothing can be made that relies on the name still meaning that link.
 */
export function originMadeAtOf(diagramId: string, storage: StorageLike = pageStorage()): string | null {
  return read(ORIGIN_MADE_KEY, storage, wholeMadeAt)[diagramId]?.linkMadeAt ?? null
}

/** Binds the diagram's origin to the link instance made at `linkMadeAt`: as a copy of one exact version is opened, with what the service confirmed, or by the first reading of the link in the page that named it. */
export function bindOriginTo(diagramId: string, linkMadeAt: string, storage: StorageLike = pageStorage()): void {
  if (!isLinkMadeAt(linkMadeAt)) return
  write(ORIGIN_MADE_KEY, storage, { ...read(ORIGIN_MADE_KEY, storage, wholeMadeAt), [diagramId]: { linkMadeAt } })
  unboundHere.delete(diagramId)
  teamLinksChanged()
}

/** What this browser knew when it last published this team link, or null where it never did or what is kept is not whole. */
export function teamLinkRecordOf(shareId: string, storage: StorageLike = pageStorage()): TeamLinkRecord | null {
  return read<TeamLinkRecord>(TEAM_LINKS_KEY, storage, wholeRecord)[shareId] ?? null
}

/**
 * The record of a link, where it belongs to the person signed in now: a record carries the account
 * its publish went out from, so another account on this browser — a teammate at the same desk — is
 * not offered the owner's publish. A record an older release left, with no account in it, stays
 * this browser's own.
 */
export function ownedRecordOf(shareId: string, storage: StorageLike = pageStorage()): TeamLinkRecord | null {
  const who = firebaseAuth().current()
  if (who === null) return null
  const book = read<TeamLinkRecord>(TEAM_LINKS_KEY, storage, wholeRecord)
  const latest = book[shareId]
  return book[accountRecordKey(shareId, who.uid)] ??
    (latest && (latest.publisherUid === undefined || latest.publisherUid === who.uid) ? latest : null)
}

const accountRecordKey = (shareId: string, uid: string): string => `${shareId}:${uid}`

/** Remembers a publish of a team link, in place of any record of it this browser had. */
export function setTeamLinkRecord(shareId: string, record: TeamLinkRecord, storage: StorageLike = pageStorage()): void {
  const book = read<TeamLinkRecord>(TEAM_LINKS_KEY, storage, wholeRecord)
  const previous = book[shareId]
  if (previous?.publisherUid && previous.publisherUid !== record.publisherUid) {
    book[accountRecordKey(shareId, previous.publisherUid)] = previous
  }
  if (record.publisherUid) delete book[accountRecordKey(shareId, record.publisherUid)]
  book[shareId] = record
  write(TEAM_LINKS_KEY, storage, book)
  teamLinksChanged()
}

/** Drops only this account's base. The origins and other accounts' records stay available. */
export function forgetTeamLinkRecord(shareId: string, uid: string, storage: StorageLike = pageStorage()): void {
  const book = read<TeamLinkRecord>(TEAM_LINKS_KEY, storage, wholeRecord)
  if (book[shareId]?.publisherUid === undefined || book[shareId]?.publisherUid === uid) delete book[shareId]
  delete book[accountRecordKey(shareId, uid)]
  write(TEAM_LINKS_KEY, storage, book)
  teamLinksChanged()
}

/**
 * The title and lifetime a sheet's fields hold where it opens on a link this browser published before: what that
 * publish carried. A record without them — one an older release kept — gives no title and the usual 90 days, and
 * the service keeps the link's own title where an update sends none.
 */
export function restoredTeamState(record: TeamLinkRecord | null): { title: string; days: 30 | 90 | 365 } {
  return { title: record?.title ?? '', days: record?.days ?? 90 }
}

/** Reads a map from the storage, making each entry whole. Anything it cannot make sense of is left out, one entry at a time. */
function read<T>(key: string, storage: StorageLike, whole: (value: Record<string, unknown>) => T | null): Record<string, T> {
  let parsed: unknown
  try {
    parsed = JSON.parse(storage.getItem(key) ?? '{}')
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  // What is kept is read back without being trusted, as a file is: one entry that is not whole takes nothing from the rest.
  return Object.fromEntries(
    Object.entries(parsed).flatMap(([name, value]) => {
      if (!isRecord(value)) return []
      const made = whole(value)
      return made === null ? [] : [[name, made]]
    }),
  )
}

/** Keeps a map in the storage, quietly going without where the browser will not take it. */
function write(key: string, storage: StorageLike, book: Record<string, unknown>): void {
  try {
    storage.setItem(key, JSON.stringify(book))
  } catch {
    // The memory is not worth a broken page: the sheet goes on without it.
  }
}

/** What is kept of an origin as one, or null where it is not. */
function wholeOrigin(value: Record<string, unknown>): Origin | null {
  if (!(isText(value.share) && SHARE_ID.test(value.share) && isNumber(value.version) && Number.isInteger(value.version) && value.version >= 1)) return null
  return { share: value.share, version: value.version }
}

/** Remembers that a diagram arrived through an ordinary share link. A team link keeps an Origin instead; the two are never mixed. */
export function setLinkOrigin(diagramId: string, storage: StorageLike = pageStorage()): void {
  write(LINK_ORIGINS_KEY, storage, { ...read(LINK_ORIGINS_KEY, storage, wholeLinkOrigin), [diagramId]: { at: new Date().toISOString() } })
}

/** Whether a diagram arrived through an ordinary share link, as far as this browser knows. */
export function linkOriginOf(diagramId: string, storage: StorageLike = pageStorage()): boolean {
  return read(LINK_ORIGINS_KEY, storage, wholeLinkOrigin)[diagramId] !== undefined
}

/** What is kept of an ordinary link origin as one, or null where it is not. */
function wholeLinkOrigin(value: Record<string, unknown>): { at: string } | null {
  return isText(value.at) ? { at: value.at } : null
}

function clearBinding(diagramId: string, storage: StorageLike): void {
  const made = read(ORIGIN_MADE_KEY, storage, wholeMadeAt)
  delete made[diagramId]
  write(ORIGIN_MADE_KEY, storage, made)
}

/** What is kept of an origin's binding as one, or null where it is not. */
function wholeMadeAt(value: Record<string, unknown>): { linkMadeAt: string } | null {
  return isText(value.linkMadeAt) && isLinkMadeAt(value.linkMadeAt) ? { linkMadeAt: value.linkMadeAt } : null
}

/**
 * What is kept of a record as one, or null where it is not. The drawing it kept must still read: one that cannot is
 * no base to publish from. A title or lifetime an older release left out is filled with what the sheet would have
 * sent — no title, and the usual 90 days — so a record from before either was kept still stands.
 */
function wholeRecord(value: Record<string, unknown>): TeamLinkRecord | null {
  if (!(isNumber(value.version) && Number.isInteger(value.version) && value.version >= 1 && isText(value.note) && isText(value.summary) && isText(value.diagramJson) && isText(value.publishedAt))) {
    return null
  }
  try {
    JSON.parse(value.diagramJson)
  } catch {
    return null
  }
  const landing = wholeLanding(value.landing)
  const publisherUid = isText(value.publisherUid) ? value.publisherUid : undefined
  return {
    version: value.version,
    note: value.note,
    summary: value.summary,
    ...(landing !== undefined ? { landing } : {}),
    diagramJson: value.diagramJson,
    ...(typeof value.includesEvidence === 'boolean' ? { includesEvidence: value.includesEvidence } : {}),
    publishedAt: value.publishedAt,
    ...(publisherUid !== undefined ? { publisherUid } : {}),
    title: isText(value.title) ? value.title : '',
    days: value.days === 30 || value.days === 90 || value.days === 365 ? value.days : 90,
  }
}

function wholeLanding(value: unknown): Landing | undefined {
  if (!isRecord(value) || !isText(value.diagram) || value.diagram === '') return undefined
  if (value.block === undefined) return { diagram: value.diagram }
  if (!isText(value.block) || value.block === '') return undefined
  return { diagram: value.diagram, block: value.block }
}
