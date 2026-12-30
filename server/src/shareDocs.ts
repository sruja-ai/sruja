import { fieldsOf, TITLE_LIMIT, directoryEntryOf, directoryText } from '../../src/io/directoryEntry.ts'
import { readAccess } from './accessRules.ts'
import { dependencyFields } from './dependencies.ts'
import type { Hook, Landing, LinkIdentity, ListedShare, ShareRecord, ShareSummary, TeamPublish, TeamVersion, Watcher } from './records.ts'
import { readSlack } from './slackRules.ts'
import { readTeamsInstallation } from './teamsReviewAuth.ts'

/* Converts records to and from the data of their Firestore docs. `shareRecords.ts` reads and writes the docs. */

/**
 * The data of a link with its listing, made from the Workspace and the diagram in that data. With `recordDependencies`
 * it also has the systems the diagram points at.
 */
export function withListing(data: Record<string, unknown>, recordDependencies = false): Record<string, unknown> {
  const published = readJson(data.diagramJson)
  const entry = directoryEntryOf(published)
  return {
    ...withoutListing(data),
    listedDomain: data.teamDomain,
    directoryEntry: JSON.stringify(entry),
    ...(recordDependencies ? dependencyFields(data.teamDomain, published, entry.team) : {}),
  }
}

/** The data of a link without its listing and what is kept with it. */
export function withoutListing({ listedDomain: _domain, listingId: _listingId, mcpReaders: _readers, directoryEntry: _entry, dependsOn: _ids, dependsOnTeam: _team, ...unlisted }: Record<string, unknown>): Record<string, unknown> {
  return unlisted
}

/** Returns null for text that is not JSON. */
export function readJson(text: unknown): unknown {
  try {
    return JSON.parse(String(text))
  } catch {
    return null
  }
}

// Reject stale reader opt-ins even if a previous service version preserved the field.
export function readerBinding(record: ShareRecord) {
  return JSON.stringify([record.ownerUid, record.ownershipEpoch ?? 0, record.access?.revision ?? '',
    record.listingId, record.version ?? 1, record.createdAt.getTime()])
}

export function listedShareOf(id: string, data: Record<string, unknown>): ListedShare {
  const record = fromData(id, data)
  const { mode, title, teamDomain, version, publishedAt, expiresAt, createdAt, ownerUid, access } = record
  const entry = readJson(data.directoryEntry) as ListedShare['entry'] | null
  const { revision, binding } = fieldsOf(readJson(data.mcpReaders))
  return { id, mode, createdAt, ownerUid, access, ...(typeof revision === 'string' && binding === readerBinding(record) && { mcpPolicyRevision: revision }), title: directoryText(title, TITLE_LIMIT), teamDomain, version: version ?? 1, publishedAt, expiresAt, entry: entry ?? directoryEntryOf(null) }
}

/** Marks a version, watcher or channel with the link it is made for, since an id can be used again once its link has stopped. */
export const madeFor = (link: Pick<LinkIdentity, 'createdAt'>, data: Record<string, unknown>): Record<string, unknown> => ({ ...data, linkMadeAt: link.createdAt })

/**
 * Whether a version, watcher or channel belongs to this link, and not to an earlier one with the same id. One written
 * before `linkMadeAt` was kept is told by its own time: it is never older than its link.
 */
export function belongsTo(link: Pick<LinkIdentity, 'createdAt'>, linkMadeAt: unknown, writtenAt: unknown): boolean {
  const made = link.createdAt.getTime()
  return linkMadeAt === undefined ? when(writtenAt).getTime() >= made : when(linkMadeAt).getTime() === made
}

/** Whether a link has not expired. The TTL policy can take a day to delete one that has. */
export const isLive = (data: Record<string, unknown>, now: Date): boolean => when(data.expiresAt) > now

/** Whether the link kept now is still the one the caller read, and not another made under the same id since. Its owner can have changed. */
export const isSameLink = (kept: Record<string, unknown>, read: LinkIdentity): boolean =>
  kept.mode === read.mode && kept.personalTeam === read.personalTeam && kept.teamDomain === read.teamDomain && when(kept.createdAt).getTime() === read.createdAt.getTime()

export const isSameOwner = (kept: Record<string, unknown>, read: LinkIdentity): boolean => isSameLink(kept, read) && kept.ownerUid === read.ownerUid

/** The listing and the access are not written from here: a record read earlier could bring back what its owner has taken away since. */
export function toData(record: Omit<ShareRecord, 'id'>): Record<string, unknown> {
  return {
    ownerUid: record.ownerUid,
    mode: record.mode,
    title: record.title,
    ...(record.personalTeam ? { personalTeam: true } : {}),
    ...(record.teamDomain ? { teamDomain: record.teamDomain } : {}),
    ...(record.days ? { days: record.days } : {}),
    ...(record.wordDigest ? { wordDigest: record.wordDigest } : {}),
    ...(record.blobName ? { blobName: record.blobName } : {}),
    ...(record.diagramJson !== undefined ? { diagramJson: record.diagramJson } : {}),
    ...(record.version !== undefined ? { version: record.version } : {}),
    ...(record.note !== undefined ? { note: record.note } : {}),
    ...(record.summary !== undefined ? { summary: record.summary } : {}),
    ...(record.landing !== undefined ? { landing: record.landing } : {}),
    ...(record.publishedAt !== undefined ? { publishedAt: record.publishedAt } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    // A Date is stored as a Timestamp, which is what the TTL policy counts from.
    expiresAt: record.expiresAt,
  }
}

export function fromData(id: string, data: Record<string, unknown>): ShareRecord {
  const landing = readLanding(data.landing)
  return {
    id,
    ownerUid: String(data.ownerUid ?? ''),
    mode: data.mode === 'team' ? 'team' : 'link',
    title: String(data.title ?? ''),
    ...(data.personalTeam === true ? { personalTeam: true } : {}),
    ...(typeof data.teamDomain === 'string' ? { teamDomain: data.teamDomain } : {}),
    ...(typeof data.days === 'number' ? { days: data.days } : {}),
    ...(typeof data.wordDigest === 'string' ? { wordDigest: data.wordDigest } : {}),
    ...(typeof data.blobName === 'string' ? { blobName: data.blobName } : {}),
    ...(typeof data.diagramJson === 'string' ? { diagramJson: data.diagramJson } : {}),
    ...(typeof data.version === 'number' ? { version: data.version } : {}),
    ...(typeof data.note === 'string' ? { note: data.note } : {}),
    ...(typeof data.summary === 'string' ? { summary: data.summary } : {}),
    ...(landing !== undefined ? { landing } : {}),
    ...(data.publishedAt !== undefined ? { publishedAt: when(data.publishedAt) } : {}),
    ...(typeof data.listingId === 'string' ? { listingId: data.listingId } : {}),
    ...(typeof data.mcpReaders === 'string' ? { mcpReaders: data.mcpReaders } : {}),
    ...(typeof data.listedDomain === 'string' ? { listedDomain: data.listedDomain } : {}),
    ...(data.access === undefined ? {} : { access: typeof data.access === 'string' ? readAccess(readJson(data.access)) : null }),
    ...(data.slack === undefined ? {} : { slack: typeof data.slack === 'string' ? readSlack(readJson(data.slack)) : null }),
    ...(data.teams === undefined ? {} : { teams: typeof data.teams === 'string' ? readTeamsInstallation(readJson(data.teams)) : null }),
    ...(typeof data.ownershipEpoch === 'number' ? { ownershipEpoch: data.ownershipEpoch } : {}),
    ...(typeof data.teamsInstallSeq === 'number' ? { teamsInstallSeq: data.teamsInstallSeq } : {}),
    createdAt: when(data.createdAt),
    updatedAt: when(data.updatedAt),
    expiresAt: when(data.expiresAt),
  }
}

export function toVersionData(version: TeamVersion): Record<string, unknown> {
  return {
    n: version.n,
    diagramJson: version.diagramJson,
    note: version.note,
    summary: version.summary,
    ...(version.landing !== undefined ? { landing: version.landing } : {}),
    publishedAt: version.publishedAt,
    publishedBy: version.publishedBy,
    // A version stops with its link: this is copied from the link at publish time, so the service can refuse an
    // expired version, and the TTL policy on this collection group takes the history when the link is gone.
    expiresAt: version.expiresAt,
  }
}

export function fromVersionData(data: Record<string, unknown>): TeamVersion {
  const landing = readLanding(data.landing)
  return {
    n: Number(data.n ?? 0),
    diagramJson: String(data.diagramJson ?? ''),
    note: String(data.note ?? ''),
    summary: String(data.summary ?? ''),
    ...(landing !== undefined ? { landing } : {}),
    publishedAt: when(data.publishedAt),
    publishedBy: String(data.publishedBy ?? ''),
    expiresAt: when(data.expiresAt),
  }
}

/** The version doc a publish keeps beside the link, read out of the record that lands under it. */
export function versionDataOf(record: TeamPublish): TeamVersion {
  return {
    n: record.version ?? 1,
    diagramJson: record.diagramJson ?? '',
    note: record.note ?? '',
    summary: record.summary ?? '',
    ...(record.landing !== undefined ? { landing: record.landing } : {}),
    publishedAt: record.publishedAt ?? record.updatedAt,
    publishedBy: record.publishedBy,
    expiresAt: record.expiresAt,
  }
}

function readLanding(value: unknown): Landing | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { diagram, block } = value as { diagram?: unknown; block?: unknown }
  if (typeof diagram !== 'string' || diagram === '') return undefined
  if (block === undefined) return { diagram }
  if (typeof block !== 'string' || block === '') return undefined
  return { diagram, block }
}

export function toWatcherData(watcher: Watcher): Record<string, unknown> {
  return {
    uid: watcher.uid,
    since: watcher.since,
    lastSeenVersion: watcher.lastSeenVersion,
    // The expiry the watcher's link had at the moment they watched: the TTL policy on this collection group takes
    // the doc when that moment's life runs out, and the endpoints refuse on the link's own expiry before then.
    expiresAt: watcher.expiresAt,
  }
}

export function fromWatcherData(data: Record<string, unknown>): Watcher {
  return {
    uid: String(data.uid ?? ''),
    since: when(data.since),
    lastSeenVersion: Number(data.lastSeenVersion ?? 0),
    expiresAt: when(data.expiresAt),
  }
}

export function toHookData(hook: Hook): Record<string, unknown> {
  return {
    n: hook.n,
    // The one field of a hook no answer ever gives back: it stays here for the posts alone.
    url: hook.url,
    failures: hook.failures,
    disabled: hook.disabled,
    createdAt: hook.createdAt,
    // The expiry the hook's link had at the moment it was added, for the same reason as the watcher's.
    expiresAt: hook.expiresAt,
  }
}

export function fromHookData(data: Record<string, unknown>): Hook {
  return {
    n: Number(data.n ?? 0),
    url: String(data.url ?? ''),
    failures: Number(data.failures ?? 0),
    disabled: data.disabled === true,
    createdAt: when(data.createdAt),
    expiresAt: when(data.expiresAt),
  }
}

/** What `summaryOf` reads of a link. The diagram body is never asked for. */
export const SUMMARY_FIELDS = ['access', 'ownerUid', 'mode', 'title', 'personalTeam', 'teamDomain', 'days', 'createdAt', 'updatedAt', 'expiresAt']

export function summaryOf(id: string, data: Record<string, unknown>): ShareSummary {
  const full = fromData(id, data)
  return {
    id,
    ownerUid: full.ownerUid,
    ...(full.access === undefined ? {} : { access: full.access }),
    mode: full.mode,
    title: full.title,
    ...(full.personalTeam ? { personalTeam: true } : {}),
    ...(full.teamDomain ? { teamDomain: full.teamDomain } : {}),
    ...(full.days ? { days: full.days } : {}),
    createdAt: full.createdAt,
    updatedAt: full.updatedAt,
    expiresAt: full.expiresAt,
  }
}

export function when(value: unknown): Date {
  if (value instanceof Date) return value
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate()
  }
  const at = new Date(value as string | number)
  // A record with no valid expiry is treated as expired: Task 4 answers 404 `none` for it.
  return Number.isNaN(at.getTime()) ? new Date(0) : at
}
