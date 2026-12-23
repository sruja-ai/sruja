import type { Firestore, Timestamp } from '@google-cloud/firestore'
import type { Hook, LinkIdentity, ListedShare, ShareMode, ShareRecord, ShareSummary, ShareStore, TeamPublish, TeamVersion, Watcher } from './records.ts'
import { mayPublish } from './accessRules.ts'
import { fromData, fromHookData, fromVersionData, fromWatcherData, listedShareOf, summaryOf, toData, toHookData, toVersionData, toWatcherData, versionDataOf, when, withListing } from './shareDocs.ts'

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
 * A link listed in the directory of its Workspace has `listedDomain` and `directoryEntry` on its own doc. The entry is
 * made from the diagram on that doc in the transaction that writes it, so it cannot fall behind, a write that does not
 * go through changes neither, and nothing is left to clean up when the link goes. It is one JSON string, like the diagram.
 * Who else may publish, and the open offer of the ownership, are one JSON string in `access` on the link doc. A publish
 * keeps it as it stands.
 *
 * `directories/{workspace}` holds only when its listings last changed. Every transaction that adds or keeps a listing
 * reads and writes it, so two at the same time conflict and the second counts again.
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
  runTransaction<T>(fn: (tx: ShareTransaction) => Promise<T>): Promise<T>
}

export type ShareTransaction = {
  get(doc: ShareDoc): Promise<{ exists: boolean; data?: () => Record<string, unknown> | undefined }>
  set(doc: ShareDoc, data: Record<string, unknown>): Promise<unknown>
  delete(doc: ShareDoc): Promise<unknown>
}

const COLLECTION = 'shares'
/** One document per Workspace, written each time a link is listed in it or a listed link is published. */
const DIRECTORIES = 'directories'
/** The list fields only. The diagram body is never asked for. */
const LIST_FIELDS = ['ownerUid', 'mode', 'title', 'teamDomain', 'days', 'createdAt', 'updatedAt', 'expiresAt']

/** What a directory search reads. The diagram body is never asked for. */
const DIRECTORY_FIELDS = ['mode', 'title', 'teamDomain', 'version', 'publishedAt', 'expiresAt', 'directoryEntry']

/** Whether a link has not expired. The TTL policy can take a day to delete one that has. */
const isLive = (data: Record<string, unknown>, now: Date): boolean => when(data.expiresAt) > now

/** Whether the link kept now is still the one the caller read, and not another made under the same id since. Its owner can have changed. */
const isSameLink = (kept: Record<string, unknown>, read: LinkIdentity): boolean =>
  kept.mode === read.mode && kept.teamDomain === read.teamDomain && when(kept.createdAt).getTime() === read.createdAt.getTime()

const isSameOwner = (kept: Record<string, unknown>, read: LinkIdentity): boolean => isSameLink(kept, read) && kept.ownerUid === read.ownerUid

export function shareRecords(db: Firestore | ShareDb, clock: () => Date = () => new Date()): ShareStore {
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
  const listedDocs = async (domain: string, ...fields: string[]) => (await dbr.collection(COLLECTION).select(...fields).where('listedDomain', '==', domain).get()).docs
  /** The directory read under way in each Workspace, and the one that starts after it. */
  const reads = new Map<string, { current: Promise<ListedShare[]>; next?: Promise<ListedShare[]> }>()
  const startRead = (domain: string): Promise<ListedShare[]> => {
    const current = listedDocs(domain, ...DIRECTORY_FIELDS).then((docs) => docs.map((one) => listedShareOf(one.id, one.data())))
    const own: { current: Promise<ListedShare[]>; next?: Promise<ListedShare[]> } = { current }
    reads.set(domain, own)
    const forget = () => {
      if (own.next === undefined) reads.delete(domain)
    }
    void current.then(forget, forget)
    return current
  }
  /**
   * One read can be several megabytes, so searches at the same time share one. A search never joins a read that has
   * already begun, which could still hold a link unlisted since: it shares the next one.
   */
  const listedIn = (domain: string): Promise<ListedShare[]> => {
    const underWay = reads.get(domain)
    if (underWay === undefined) return startRead(domain)
    const startNext = () => startRead(domain)
    underWay.next ??= underWay.current.then(startNext, startNext)
    return underWay.next
  }
  /** Makes the transaction conflict with every other one that adds or keeps a listing in this Workspace. */
  const touchDirectory = async (tx: ShareTransaction, domain: string): Promise<void> => {
    const directory = dbr.collection(DIRECTORIES).doc(domain)
    await tx.get(directory)
    await tx.set(directory, { listedAt: clock() })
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
    async publishVersion(id, record, previousN, keep, baseline) {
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
        const before = kept.data?.() ?? {}
        // The version alone does not tell: a link stopped and made again under this id starts at version 1 too, and may
        // belong to someone else or to another Workspace.
        if (kept.exists && !isSameOwner(before, record)) return 'stale'
        // Read here for the same reason: the owner may have taken the publisher away since the request was let in.
        if (kept.exists && !mayPublish(fromData(id, before), record.publisherUid)) return 'refused'
        // The listing is read here and not taken from the caller: the owner may have unlisted the link since it asked.
        // One that had expired gave up its place in the directory, so it starts unlisted again.
        const wasListed = record.teamDomain !== undefined && before.listedDomain === record.teamDomain
        if (wasListed) await touchDirectory(tx, record.teamDomain!)
        // Only now is the time taken: a link that takes the place of an expired one after this conflicts with this publish.
        const isListed = wasListed && isLive(before, clock())
        if (baseline !== undefined) await tx.set(versionsAt(id).doc(String(baseline.n)), toVersionData(baseline))
        const data = { ...toData(record), ...(before.access === undefined ? {} : { access: before.access }) }
        await tx.set(doc, isListed ? withListing(data) : data)
        await tx.set(versionsAt(id).doc(String(record.version)), toVersionData(versionDataOf(record)))
        // Exactly one id can sit below the keep line after one publish: the one its count just crossed. Doc ids are
        // String(n), so it is known without asking the db.
        if (previousN !== null && previousN >= keep) await tx.delete(versionsAt(id).doc(String(previousN + 1 - keep)))
        return 'ok'
      })
    },
    async list(id, link, limit, now) {
      return dbr.runTransaction(async (tx) => {
        const doc = at(id)
        const kept = await tx.get(doc)
        const data = kept.data?.() ?? {}
        // Read again here: the link can stop, or be made again under its id, after the owner was let in.
        const domain = link.teamDomain
        if (!kept.exists || domain === undefined || !isSameOwner(data, link) || !isLive(data, now)) return 'gone'
        if (data.listedDomain === domain) return 'ok'
        // The count alone would not conflict with another listing, which writes a link of its own.
        await touchDirectory(tx, domain)
        const live = (await listedDocs(domain, 'expiresAt')).filter((one) => isLive(one.data(), now))
        if (live.length >= limit) return 'full'
        await tx.set(doc, withListing(data))
        return 'ok'
      })
    },
    async unlist(id, link) {
      await dbr.runTransaction(async (tx) => {
        const doc = at(id)
        const kept = await tx.get(doc)
        const { listedDomain, directoryEntry: _entry, ...unlisted } = kept.data?.() ?? {}
        if (listedDomain === undefined || !isSameOwner(unlisted, link)) return
        await tx.set(doc, unlisted)
      })
    },
    async changeAccess(id, link, change) {
      return dbr.runTransaction(async (tx) => {
        const doc = at(id)
        const kept = await tx.get(doc)
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, clock())) return 'gone'
        const outcome = change(fromData(id, data))
        if (outcome.ok) await tx.set(doc, { ...data, ownerUid: outcome.ownerUid, access: JSON.stringify(outcome.access) })
        return outcome
      })
    },
    listedIn,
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

export type { Hook, ShareMode, ShareRecord, ShareSummary, ShareStore, TeamPublish, TeamVersion, Watcher, Timestamp }
