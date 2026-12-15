import type { Firestore, Timestamp } from '@google-cloud/firestore'
import type { Hook, Landing, ShareMode, ShareRecord, ShareSummary, ShareStore, TeamPublish, TeamVersion, Watcher } from './records.ts'

/*
 * `shares/{id}` is what the service knows about a share that is more than sealed bytes: who owns it, whether it is a
 * team link the server can read, and when it stops. Anonymous sealed bytes stay in Cloud Storage under `s/<id>`.
 *
 * A team diagram is kept as **one JSON string**, not as nested Firestore fields. Nested fields are each indexed and
 * one document is allowed at most 40,000 index entries; a large shared bundle would make the save go wrong only for
 * big diagrams. Firestore also refuses arrays inside arrays, which a later diagram format could hit. The field is exempted
 * from indexing in `setup.sh`.
 *
 * Each publish of a team link is a version document at `shares/{id}/versions/{n}`. The link doc keeps the newest
 * version's number, note, summary and time, so the head can be answered without reading the history back.
 *
 * A person who watches a team link has a doc at `shares/{id}/watchers/{uid}`, with the day they started and the
 * newest version they have opened. `watchingFor` asks across every link's watchers at once, with a collection-group
 * query.
 *
 * A chat channel a link is told on is a doc at `shares/{id}/hooks/{n}`, with the webhook url — the one field no
 * answer gives back — and how many publishes in a row the channel has missed.
 *
 * `expiresAt` is written as a Timestamp — a string is ignored by the TTL policy and the document would stay forever.
 * The policy watches `expiresAt` on collection `shares` and on the `versions`, `watchers` and `hooks` collection
 * groups (see `setup.sh`): a version, a watcher doc and a channel doc each carry the expiry their link had at their
 * own moment, so all of them go when the link does.
 */

/** One document handle: the only face of `collection().doc()` the store needs. */
export type ShareDoc = {
  get(): Promise<{ exists: boolean; data?: () => Record<string, unknown> | undefined }>
  set(data: Record<string, unknown>): Promise<unknown>
  delete(): Promise<unknown>
}

/** What `shareRecords` uses of Firestore, so a test can stand in without the Google library. */
export type ShareDb = {
  collection(name: string): {
    doc(id: string): ShareDoc
    get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
    select(...fields: string[]): {
      where(field: string, op: string, value: unknown): {
        get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
      }
    }
    where(field: string, op: string, value: unknown): {
      get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
    }
  }
  /** Reads across every collection of one name, whatever share it sits under. */
  collectionGroup(name: string): {
    where(field: string, op: string, value: unknown): {
      get(): Promise<{ docs: { id: string; data: () => Record<string, unknown>; ref: { parent: { parent: { id: string } } } }[] }>
    }
  }
  /**
   * Every read and write in `fn` lands together or not at all, and what `fn` says comes back. Only a read taken
   * through `tx.get` joins the transaction — a plain `doc.get()` beside it is not checked against what else wrote
   * while `fn` ran, so two callers could both find the check true and both write. The ops take the same doc objects
   * `collection().doc()` returns.
   */
  runTransaction<T>(fn: (tx: { get(doc: ShareDoc): Promise<{ exists: boolean; data?: () => Record<string, unknown> | undefined }>; set(doc: ShareDoc, data: Record<string, unknown>): Promise<unknown>; delete(doc: ShareDoc): Promise<unknown> }) => Promise<T>): Promise<T>
}

const COLLECTION = 'shares'
/** The list fields only. The diagram body is never asked for. */
const LIST_FIELDS = ['ownerUid', 'mode', 'title', 'teamDomain', 'days', 'createdAt', 'updatedAt', 'expiresAt']

export function shareRecords(db: Firestore | ShareDb): ShareStore {
  // The store works the same on Firestore and on the ShareDb stand-in, so it speaks only ShareDb; the cast is the one
  // place where the two meet, and every call below is checked against ShareDb alone.
  const dbr = db as ShareDb
  const at = (id: string) => dbr.collection(COLLECTION).doc(id)
  const versionsAt = (id: string) => dbr.collection(`${COLLECTION}/${id}/versions`)
  const watchersAt = (id: string) => dbr.collection(`${COLLECTION}/${id}/watchers`)
  const hooksAt = (id: string) => dbr.collection(`${COLLECTION}/${id}/hooks`)
  /** One doc under a link, named by its collection and id — the face `adjustIfKept` is asked with. */
  const under = (name: string, sub: string, doc: string) => dbr.collection(`${COLLECTION}/${name}/${sub}`).doc(doc)
  const readVersions = async (id: string): Promise<TeamVersion[]> => {
    const asked = await versionsAt(id).get()
    return asked.docs.map((one) => fromVersionData(one.data())).sort((a, b) => a.n - b.n)
  }
  const readWatchers = async (id: string): Promise<Watcher[]> => {
    const asked = await watchersAt(id).get()
    return asked.docs.map((one) => fromWatcherData(one.data()))
  }
  const readHooks = async (id: string): Promise<Hook[]> => {
    const asked = await hooksAt(id).get()
    return asked.docs.map((one) => fromHookData(one.data())).sort((a, b) => a.n - b.n)
  }
  /**
   * One read and one write inside a transaction, so whatever this was about to write lands only on a doc that is
   * still there: one removed in between is left gone, never brought back.
   */
  const adjustIfKept = async (at: { name: string; sub: string; doc: string }, apply: (data: Record<string, unknown>) => Record<string, unknown>): Promise<boolean> =>
    dbr.runTransaction(async (tx) => {
      const doc = under(at.name, at.sub, at.doc)
      // The doc is read through the transaction, like the publish below reads its link: a read beside the
      // transaction is not checked against what else wrote, so a doc removed while this ran could be brought back.
      const kept = await tx.get(doc)
      if (!kept.exists) return false
      await tx.set(doc, apply(kept.data?.() ?? {}))
      return true
    })
  return {
    async get(id) {
      const kept = await at(id).get()
      if (!kept.exists) return null
      return fromData(id, kept.data?.() ?? {})
    },
    async put(id, record) {
      await at(id).set(toData(record))
    },
    async delete(id) {
      await at(id).delete()
    },
    async listFor(ownerUid) {
      const asked = await dbr.collection(COLLECTION).select(...LIST_FIELDS).where('ownerUid', '==', ownerUid).get()
      return asked.docs
        .map((one) => summaryOf(one.id, one.data()))
        .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
    },
    async versions(id) {
      return readVersions(id)
    },
    // Write-only: a publish prunes through `publishVersion`, which knows the one version that can have fallen below
    // the keep line. This method stays for the baseline of a link made before versions were kept — a first version
    // has nothing older to prune.
    async appendVersion(id, version) {
      await versionsAt(id).doc(String(version.n)).set(toVersionData(version))
    },
    async publishVersion(id, record, previousN, keep) {
      return dbr.runTransaction(async (tx) => {
        // The link is read through the transaction: only a read tx.get makes is checked against what else wrote
        // while this one ran, so two publishes standing on the same version cannot both go through.
        const doc = at(id)
        const kept = await tx.get(doc)
        const live = kept.exists ? Number((kept.data?.() ?? {}).version ?? 1) : null
        // What this publish stood on must still be the live version here, inside the transaction: two publishes that
        // read the same version both name it, and only the first to run finds it standing. A first make needs the
        // link to be nowhere at all.
        if (previousN === null ? kept.exists : live !== previousN) return 'stale'
        await tx.set(doc, toData(record))
        await tx.set(versionsAt(id).doc(String(record.version)), toVersionData(versionDataOf(record)))
        // Exactly one id can sit below the keep line after one publish: the one its count just crossed. Doc ids are
        // String(n), so it is known without asking the db.
        if (previousN !== null && previousN >= keep) await tx.delete(versionsAt(id).doc(String(previousN + 1 - keep)))
        return 'ok'
      })
    },
    async deleteTeam(id) {
      // The history goes first, so the link never outlives its versions. The watchers and the chat channels go with
      // them, taken at once rather than by the TTL policy, which may lag a day: a watcher doc left behind would put
      // its person back on a link that is made again under the same id.
      for (const one of await readVersions(id)) {
        await versionsAt(id).doc(String(one.n)).delete()
      }
      for (const one of await readWatchers(id)) {
        await watchersAt(id).doc(one.uid).delete()
      }
      for (const one of await readHooks(id)) {
        await hooksAt(id).doc(String(one.n)).delete()
      }
      await at(id).delete()
    },
    async watchers(id) {
      return readWatchers(id)
    },
    async watch(id, watcher) {
      const doc = watchersAt(id).doc(watcher.uid)
      const kept = await doc.get()
      // Watching again does not restart the clock: the day they first watched stands.
      const since = kept.exists ? when((kept.data?.() ?? {}).since) : watcher.since
      await doc.set(toWatcherData({ ...watcher, since }))
    },
    async unwatch(id, uid) {
      await watchersAt(id).doc(uid).delete()
    },
    async setLastSeen(id, uid, version) {
      // One read and one write in a transaction: a watcher doc taken away while this ran is left gone, not brought
      // back. The expiry is written back exactly as it was kept — opening the link moves the last seen, never the
      // day the doc goes; a publish extends the link, not the watcher docs it already has.
      await adjustIfKept({ name: id, sub: 'watchers', doc: uid }, (data) => ({
        uid: String(data.uid ?? uid),
        email: String(data.email ?? ''),
        since: when(data.since),
        lastSeenVersion: version,
        ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
      }))
    },
    async watchingFor(uid) {
      const asked = await dbr.collectionGroup('watchers').where('uid', '==', uid).get()
      return asked.docs.map((one) => ({ id: one.ref.parent.parent.id, watcher: fromWatcherData(one.data()) }))
    },
    async hooks(id) {
      return readHooks(id)
    },
    async putHook(id, hook) {
      await hooksAt(id).doc(String(hook.n)).set(toHookData(hook))
    },
    async deleteHook(id, n) {
      await hooksAt(id).doc(String(n)).delete()
    },
    adjustIfKept,
  }
}

function toData(record: Omit<ShareRecord, 'id'>): Record<string, unknown> {
  return {
    ownerUid: record.ownerUid,
    mode: record.mode,
    title: record.title,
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

function fromData(id: string, data: Record<string, unknown>): ShareRecord {
  const landing = readLanding(data.landing)
  return {
    id,
    ownerUid: String(data.ownerUid ?? ''),
    mode: data.mode === 'team' ? 'team' : 'link',
    title: String(data.title ?? ''),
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
    createdAt: when(data.createdAt),
    updatedAt: when(data.updatedAt),
    expiresAt: when(data.expiresAt),
  }
}

function toVersionData(version: TeamVersion): Record<string, unknown> {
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

function fromVersionData(data: Record<string, unknown>): TeamVersion {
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
function versionDataOf(record: TeamPublish): TeamVersion {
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

function toWatcherData(watcher: Watcher): Record<string, unknown> {
  return {
    uid: watcher.uid,
    email: watcher.email,
    since: watcher.since,
    lastSeenVersion: watcher.lastSeenVersion,
    // The expiry the watcher's link had at the moment they watched: the TTL policy on this collection group takes
    // the doc when that moment's life runs out, and the endpoints refuse on the link's own expiry before then.
    expiresAt: watcher.expiresAt,
  }
}

function fromWatcherData(data: Record<string, unknown>): Watcher {
  return {
    uid: String(data.uid ?? ''),
    email: String(data.email ?? ''),
    since: when(data.since),
    lastSeenVersion: Number(data.lastSeenVersion ?? 0),
    expiresAt: when(data.expiresAt),
  }
}

function toHookData(hook: Hook): Record<string, unknown> {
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

function fromHookData(data: Record<string, unknown>): Hook {
  return {
    n: Number(data.n ?? 0),
    url: String(data.url ?? ''),
    failures: Number(data.failures ?? 0),
    disabled: data.disabled === true,
    createdAt: when(data.createdAt),
    expiresAt: when(data.expiresAt),
  }
}

function summaryOf(id: string, data: Record<string, unknown>): ShareSummary {
  const full = fromData(id, data)
  return {
    id,
    ownerUid: full.ownerUid,
    mode: full.mode,
    title: full.title,
    ...(full.teamDomain ? { teamDomain: full.teamDomain } : {}),
    ...(full.days ? { days: full.days } : {}),
    createdAt: full.createdAt,
    updatedAt: full.updatedAt,
    expiresAt: full.expiresAt,
  }
}

function when(value: unknown): Date {
  if (value instanceof Date) return value
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate()
  }
  const at = new Date(value as string | number)
  // A record with no valid expiry is treated as expired: Task 4 answers 404 `none` for it.
  return Number.isNaN(at.getTime()) ? new Date(0) : at
}

export type { Hook, ShareMode, ShareRecord, ShareSummary, ShareStore, TeamPublish, TeamVersion, Watcher, Timestamp }
