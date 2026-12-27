import type { Hook, LinkIdentity, ListedShare, OwnerWrite, ShareMode, ShareRecord, ShareSummary, ShareStore, TeamPublish, TeamVersion, Watcher } from './records.ts'
import { readDependants } from './dependants.ts'
import { feedbackRecords } from './feedbackRecords.ts'
import { noticeRecords } from './noticeRecords.ts'
import { reviewRecords } from './reviewRecords.ts'
import { slackRecords } from './slackRecords.ts'
import { isAudienceShown, mayPublish, mayRead, workspaceWide } from './accessRules.ts'
import { keptUnder, keptVersions, renewKept } from './underLink.ts'
import type { ShareDb, ShareTransaction } from './shareDb.ts'
import { withReader } from './readerTransaction.ts'
import { belongsTo, fromData, fromHookData, fromVersionData, fromWatcherData, isLive, isSameLink, isSameOwner, listedShareOf, madeFor, SUMMARY_FIELDS, summaryOf, toData, toHookData, toVersionData, toWatcherData, versionDataOf, when, withListing, withoutListing } from './shareDocs.ts'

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
 * A review of one version is a doc at `shares/{id}/reviews/{n}`, with who asked, who was asked and every decision since
 * (`reviewRecords.ts`). Its decisions outlive the version's numbered copy. `waitingFor` lists who is still to decide, and
 * `reviewsWaitingFor` asks for it across every link, with a collection-group query like the watchers'.
 *
 * A version doc also has `publisherUid`, the account that published it. No answer gives it back.
 *
 * A link listed in the directory of its Workspace has `listedDomain` and `directoryEntry` on its own doc. The entry is
 * made from the diagram on that doc in the transaction that writes it, so it cannot fall behind, a write that does not
 * go through changes neither, and nothing is left to clean up when the link goes. It is one JSON string, like the diagram.
 * With it go `dependsOn` and `dependsOnTeam`, where they are recorded (`dependencies.ts`).
 * The audience, readers, publishers, and the open offer of the ownership, are one JSON string in `access` on the link doc. A publish
 * keeps it as it stands. So are the link's Slack installation in `slack` and the state of a connect waiting in `slackPending`
 * (`slackRecords.ts`); they go in the same transaction that changes the owner, since an installation is the owner's alone. A notice
 * to a reviewer is claimed, rechecked and settled on the review's own document, beside its decisions.
 *
 * `directories/{workspace}` holds only when its listings last changed. Every transaction that adds or keeps a listing
 * reads and writes it, so two at the same time conflict and the second counts again.
 *
 * `cancelledPublishes/{id}:{account}` records a first publish given up before it arrived. Older markers use just the link id.
 *
 * Each version, watcher, thread, channel and review has `linkMadeAt`, the time its link was made. An id can be used again once its link
 * has stopped, by someone in another Workspace too, and nothing left from the earlier link counts for the new one.
 *
 * `expiresAt` is written as a Timestamp — a string is ignored by the TTL policy and the document would stay forever.
 * The policy watches `expiresAt` on collection `shares` and on the `versions`, `watchers`, `threads`, `hooks` and `reviews`
 * collection groups (see `setup.sh`). A renewal updates each live thread in the publish transaction, and moves each version,
 * watcher, channel and review to the link's new expiry in the same one (`underLink.ts`), so they go when the link goes.
 */

const COLLECTION = 'shares'
/** One document per Workspace, written each time a link is listed in it or a listed link is published. */
const DIRECTORIES = 'directories'
/** One document per link and account whose first publish was cancelled before it arrived. */
const CANCELLED = 'cancelledPublishes'
/** Far longer than a request can stay on its way. */
const CANCELLED_FOR = 24 * 60 * 60 * 1000

/** What a directory search reads. The diagram body is never asked for. */
const DIRECTORY_FIELDS = ['access', 'ownerUid', 'createdAt', 'mode', 'title', 'teamDomain', 'version', 'publishedAt', 'expiresAt', 'directoryEntry']

export function shareRecords(db: ShareDb, clock: () => Date = () => new Date()): ShareStore {
  // Starts update the shared thread index. Other writes update one thread. Avoid competing
  // for those locks in this instance, while the database still arbitrates across instances.
  const feedbackWrites = new Map<string, Promise<void>>()
  async function inOrder<T>(key: string, write: () => Promise<T>): Promise<T> {
    const previous = feedbackWrites.get(key) ?? Promise.resolve()
    const result = previous.then(write)
    // A failed write belongs to its caller alone. Always release the next waiter.
    const tail = result.then(() => {}, () => {})
    feedbackWrites.set(key, tail)
    try {
      return await result
    } finally {
      if (feedbackWrites.get(key) === tail) feedbackWrites.delete(key)
    }
  }
  const at = (id: string) => db.collection(COLLECTION).doc(id)
  const cancelledAt = (id: string, uid: string) => {
    const account = btoa(String.fromCharCode(...new TextEncoder().encode(uid))).replaceAll('/', '_')
    return db.collection(CANCELLED).doc(`${id}:${account}`)
  }
  const wasCancelled = async (tx: ShareTransaction, id: string, uid: string): Promise<boolean> =>
    (await tx.get(cancelledAt(id, uid))).exists || (await tx.get(db.collection(CANCELLED).doc(id))).data?.()?.uid === uid
  const versionsAt = (id: string) => db.collection(`${COLLECTION}/${id}/versions`)
  const watchersAt = (id: string) => db.collection(`${COLLECTION}/${id}/watchers`)
  const hooksAt = (id: string) => db.collection(`${COLLECTION}/${id}/hooks`)
  /** One doc under a link, named by its collection and id — the face `adjustIfKept` is asked with. */
  const under = (name: string, sub: string, doc: string) => db.collection(`${COLLECTION}/${name}/${sub}`).doc(doc)
  /** Runs a change only the owner may make, on the link as it is in the transaction: it can have stopped, or moved to someone else, after the request was let in. */
  const asOwner = (id: string, link: LinkIdentity, change: (tx: ShareTransaction, data: Record<string, unknown>) => Promise<unknown>): Promise<OwnerWrite> =>
    db.runTransaction(async (tx) => {
      const kept = await tx.get(at(id))
      const data = kept.data?.() ?? {}
      if (!kept.exists || !isSameLink(data, link)) return 'gone'
      if (!isSameOwner(data, link)) return 'refused'
      await change(tx, data)
      return 'ok'
    })
  /** Runs a change as a reader of the link, as the link is in the transaction. Returns false where the reader may no longer open it. */
  const asReader = (id: string, link: LinkIdentity, uid: string, change: (tx: ShareTransaction, current: ShareRecord) => Promise<unknown>): Promise<boolean> =>
    withReader(db, clock, id, link, uid, async (tx, current) => {
      await change(tx, current)
      return true
    })
  /** Deletes what a stopped link leaves under its id. A link made again meanwhile keeps its own. */
  const clear = async (link: LinkIdentity, name: string, writtenAt: string): Promise<void> => {
    const under = db.collection(name)
    for (const { id } of (await under.get()).docs) {
      await db.runTransaction(async (tx) => {
        const data = (await tx.get(under.doc(id))).data?.()
        if (data !== undefined && belongsTo(link, data.linkMadeAt, data[writtenAt])) await tx.delete(under.doc(id))
      })
    }
  }
  const listedDocs = async (domain: string, ...fields: string[]) => (await db.collection(COLLECTION).select(...fields).where('listedDomain', '==', domain).get()).docs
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
    const directory = db.collection(DIRECTORIES).doc(domain)
    await tx.get(directory)
    await tx.set(directory, { listedAt: clock() })
  }
  /**
   * One read and one write inside a transaction, so whatever this was about to write lands only on a doc that is
   * still there: one removed in between is left gone, never brought back.
   */
  const adjustIfKept = async (at: { name: string; sub: string; doc: string }, apply: (data: Record<string, unknown>) => Record<string, unknown>): Promise<boolean> =>
    db.runTransaction(async (tx) => {
      const doc = under(at.name, at.sub, at.doc)
      // The doc is read through the transaction, like the publish below reads its link: a read beside the
      // transaction is not checked against what else wrote, so a doc removed while this ran could be brought back.
      const kept = await tx.get(doc)
      if (!kept.exists) return false
      await tx.set(doc, apply(kept.data?.() ?? {}))
      return true
    })
  return {
    ...noticeRecords(db, clock),
    ...slackRecords(db, clock),
    feedback(link, person, asked, tellPeople) {
      // Check the current link identity, expiry and reader inside each queued write.
      const start = typeof asked === 'object' && asked.action === 'start'
      // Firestore may have committed the first batch even if its internal retry reports a conflict.
      const threadId = start ? crypto.randomUUID() : undefined
      const run = () => withReader(db, clock, link.id, link, person.uid, (tx, current, data, now) =>
        feedbackRecords(db, link.id).feedback(tx, current, data, person, now, asked, tellPeople, threadId), start ? 'start' : undefined)
      if (!asked || asked === 'tasks') return run()
      return inOrder(JSON.stringify([link.id, asked.action === 'start' ? null : asked.id]), run)
    },
    review(link, person, asked) {
      return withReader(db, clock, link.id, link, person.uid, (tx, current, data, now) =>
        reviewRecords(db, link.id).review(tx, current, data, person, now, asked), asked ? undefined : 'summary')
    },
    async reviewsWaitingFor(address) {
      const asked = await db.collectionGroup('reviews').where('waitingFor', 'array-contains', address.trim().toLowerCase()).select('n', 'askedAt').get()
      return asked.docs.map((one) => {
        const data = one.data()
        return { id: one.ref.parent.parent.id, version: Number(data.n), askedAt: when(data.askedAt).toISOString() }
      })
    },
    async get(id, fields) {
      if (fields === 'summary') {
        const [row] = await db.getAll(at(id), { fieldMask: SUMMARY_FIELDS })
        const data = row!.data()
        return data ? fromData(id, data) : null
      }
      const kept = await at(id).get()
      if (!kept.exists) return null
      return fromData(id, kept.data?.() ?? {})
    },
    async put(id, record) {
      // Missing access means Workspace-wide on legacy links. Keep named and unreadable
      // audiences explicit, just as publishVersion does when creating a team link.
      await at(id).set({ ...toData(record), ...(record.access === undefined ? {} : { access: JSON.stringify(record.access) }) })
    },
    async delete(id) {
      await at(id).delete()
    },
    async listFor(ownerUid) {
      const asked = await db.collection(COLLECTION).select(...SUMMARY_FIELDS).where('ownerUid', '==', ownerUid).get()
      return asked.docs
        .map((one) => summaryOf(one.id, one.data()))
        .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
    },
    async versions(id, link) {
      const asked = (await versionsAt(id).get()).docs.map((one) => one.data())
      return asked.filter((data) => belongsTo(link, data.linkMadeAt, data.publishedAt)).map(fromVersionData).sort((a, b) => a.n - b.n)
    },
    async publishVersion(id, record, previousN, keep, baseline, expectedAudience, recordDependencies) {
      const feedback = feedbackRecords(db, id)
      const result = await db.runTransaction(async (tx) => {
        // The link is read through the transaction: only a read tx.get makes is checked against what else wrote
        // while this one ran, so two publishes standing on the same version cannot both go through.
        const doc = at(id)
        const kept = await tx.get(doc)
        const before = kept.data?.() ?? {}
        const current = kept.exists ? fromData(id, before) : null
        // A revoked publisher must not learn that the version moved during the request.
        if (current && previousN !== null && isSameLink(before, record) && !mayRead(current, record.publisherUid)) return 'refused'
        // An update never makes a link that was stopped again.
        if (previousN !== null && !kept.exists) return 'gone'
        const live = current ? current.version ?? 1 : null
        // What this publish stood on must still be the live version here, inside the transaction: two publishes that
        // read the same version both name it, and only the first to run finds it standing. A first make needs the
        // link to be nowhere at all.
        if (previousN === null ? kept.exists : live !== previousN) return 'stale'
        if (previousN === null && await wasCancelled(tx, id, record.publisherUid)) return 'refused'
        // The version alone does not tell: a link stopped and made again under this id starts at version 1 too, and may
        // belong to someone else or to another Workspace.
        if (kept.exists && !isSameOwner(before, record)) return 'stale'
        // Firestore requires all reads before the directory write.
        const threads = await feedback.metadata(tx, before)
        // What the link keeps under it is read before that first write too: it is moved to the new expiry after.
        const toMove = current && previousN !== null ? await keptUnder(tx, db, id, current, keptVersions(previousN, keep, baseline?.n)) : undefined
        // An unlisted or expired link has given up its spot in the directory.
        const wasListed = record.teamDomain !== undefined && before.listedDomain === record.teamDomain
        if (wasListed) await touchDirectory(tx, record.teamDomain!)
        // Only now is the time taken, after the last read, which can wait: a link that takes the place of an expired one
        // after this conflicts with this publish.
        const now = clock()
        // Asked here for the same reason: the owner may have taken the publisher away, or the link may have expired, since
        // the request was let in.
        if (current && !mayPublish(current, record.publisherUid, now)) return 'refused'
        // A change of audience leaves the version as it is, so the version alone would let this reach people the publisher was not told of.
        if (current && !isAudienceShown(current, expectedAudience)) return 'audience'
        const isListed = wasListed && isLive(before, now)
        if (baseline !== undefined) await tx.set(versionsAt(id).doc(String(baseline.n)), madeFor(record, toVersionData(baseline)))
        const access = current ? before.access : JSON.stringify(record.access)
        // The Slack installation and a connect waiting are not written from the record a publisher brought: they stand as read here.
        const slack = before.slack
        const slackPending = before.slackPending
        const renewed = feedback.renew(tx, threads, current, now, record.expiresAt)
        // Only now, after every refusal: a publish that is not made moves nothing.
        if (toMove) renewKept(tx, toMove, now, record.expiresAt, db.deleteField)
        const data = { ...toData(record), ...renewed.fields, ...(access === undefined ? {} : { access }), ...(slack === undefined ? {} : { slack }), ...(slackPending === undefined ? {} : { slackPending }) }
        await tx.set(doc, isListed ? withListing(data, recordDependencies) : data)
        await tx.set(versionsAt(id).doc(String(record.version)), madeFor(record, { ...toVersionData(versionDataOf(record)), publisherUid: record.publisherUid }))
        // Exactly one id can sit below the keep line after one publish: the one its count just crossed. Doc ids are
        // String(n), so it is known without asking the db.
        if (previousN !== null && previousN >= keep) await tx.delete(versionsAt(id).doc(String(previousN + 1 - keep)))
        return { workspaceWide: workspaceWide(current ?? record), cleanup: renewed.cleanup }
      })
      if (typeof result === 'string') return result
      await result.cleanup()
      return result.workspaceWide ? 'ok' : 'quiet'
    },
    async cancelFirstPublish(id, uid) {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        if (kept.exists && kept.data?.()?.ownerUid === uid) return 'made'
        await tx.set(cancelledAt(id, uid), { uid, expiresAt: new Date(clock().getTime() + CANCELLED_FOR) })
        return 'not-made'
      })
    },
    async list(id, link, limit, now, recordDependencies) {
      return db.runTransaction(async (tx) => {
        const doc = at(id)
        const kept = await tx.get(doc)
        const data = kept.data?.() ?? {}
        // Read again here: the link can stop, or be made again under its id, after the owner was let in.
        const domain = link.teamDomain
        if (!kept.exists || domain === undefined || !isSameOwner(data, link) || !isLive(data, now)) return 'gone'
        if (!mayRead(fromData(id, data), link.ownerUid)) return 'gone'
        if (data.listedDomain === domain) return 'ok'
        // The count alone would not conflict with another listing, which writes a link of its own.
        await touchDirectory(tx, domain)
        const live = (await listedDocs(domain, 'expiresAt')).filter((one) => isLive(one.data(), now))
        if (live.length >= limit) return 'full'
        await tx.set(doc, withListing(data, recordDependencies))
        return 'ok'
      })
    },
    async unlist(id, link) {
      return asOwner(id, link, async (tx, data) => {
        if (data.listedDomain !== undefined) await tx.set(at(id), withoutListing(data))
      })
    },
    async changeAccess(id, link, change) {
      let writtenRevision: string | undefined
      return db.runTransaction(async (tx) => {
        const doc = at(id)
        const kept = await tx.get(doc)
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, clock())) return 'gone'
        const current = fromData(id, data)
        // A retry can observe our own commit. Return current bindings, even if a reader has since signed in.
        if (writtenRevision && current.access?.revision === writtenRevision) {
          return { ok: true, ownerUid: current.ownerUid, access: current.access }
        }
        const outcome = change(current)
        if (outcome.ok) {
          // Binding a reader retains the prior revision and must still recheck each account.
          if (outcome.access.revision !== current.access?.revision) writtenRevision = outcome.access.revision
          // An installation is the owner's alone. The owner changes here and nowhere else, so the Slack grant and any connect
          // waiting go in the same transaction, and the new owner connects a workspace of their own.
          const ownerChanged = outcome.ownerUid !== current.ownerUid
          tx.update(doc, { ownerUid: outcome.ownerUid, access: JSON.stringify(outcome.access), ...(ownerChanged ? { slack: db.deleteField, slackPending: db.deleteField } : {}) })
        }
        return outcome
      }, 'single-read')
    },
    listedIn,
    dependantsOf: (id, domain) => readDependants(db, id, domain),
    async deleteTeam(id, link) {
      // The link goes first: a publish, a watch or a channel that lands later finds none and writes nothing. What was
      // written before is deleted here and not left to the TTL policy, which may lag a day.
      const outcome = await asOwner(id, link, (tx) => tx.delete(at(id)))
      if (outcome !== 'ok') return outcome
      await clear(link, `${COLLECTION}/${id}/threads`, 'createdAt')
      await clear(link, `${COLLECTION}/${id}/versions`, 'publishedAt')
      await clear(link, `${COLLECTION}/${id}/watchers`, 'since')
      await clear(link, `${COLLECTION}/${id}/hooks`, 'createdAt')
      await clear(link, `${COLLECTION}/${id}/reviews`, 'askedAt')
      return 'ok'
    },
    async watchers(id) {
      return (await watchersAt(id).get()).docs.map((one) => fromWatcherData(one.data()))
    },
    async watch(id, link, watcher) {
      return asReader(id, link, watcher.uid, async (tx, current) => {
        const doc = watchersAt(id).doc(watcher.uid)
        const kept = (await tx.get(doc)).data?.()
        // Watching again does not restart the clock: the day they first watched stands.
        const since = kept !== undefined && belongsTo(current, kept.linkMadeAt, kept.since) ? when(kept.since) : watcher.since
        await tx.set(doc, madeFor(current, toWatcherData({ ...watcher, since, expiresAt: current.expiresAt })))
      })
    },
    async unwatch(id, uid, link) {
      return asReader(id, link, uid, (tx) => tx.delete(watchersAt(id).doc(uid)))
    },
    async setLastSeen(id, uid, version, link) {
      return asReader(id, link, uid, async (tx) => {
        const doc = watchersAt(id).doc(uid)
        const data = (await tx.get(doc)).data?.()
        if (data && belongsTo(link, data.linkMadeAt, data.since)) {
          const { email: _legacyEmail, ...watcher } = data
          await tx.set(doc, { ...watcher, lastSeenVersion: version })
        }
      })
    },
    async watchingFor(uid) {
      const asked = await db.collectionGroup('watchers').where('uid', '==', uid).get()
      return asked.docs.map((one) => {
        const data = one.data()
        return { id: one.ref.parent.parent.id, watcher: fromWatcherData(data), ...(data.linkMadeAt === undefined ? {} : { linkMadeAt: when(data.linkMadeAt) }) }
      })
    },
    async hooks(id, link) {
      const asked = (await hooksAt(id).get()).docs.map((one) => one.data())
      return asked.filter((data) => belongsTo(link, data.linkMadeAt, data.createdAt)).map(fromHookData).sort((a, b) => a.n - b.n)
    },
    async putHook(id, link, hook) {
      return db.runTransaction(async (tx) => {
        const data = (await tx.get(at(id))).data?.()
        if (!data || !isSameLink(data, link) || !isLive(data, clock())) return 'gone'
        if (!isSameOwner(data, link)) return 'refused'
        const current = fromData(id, data)
        if (!workspaceWide(current)) return 'restricted'
        await tx.set(hooksAt(id).doc(String(hook.n)), madeFor(current, toHookData({ ...hook, expiresAt: current.expiresAt })))
        return 'ok'
      })
    },
    async deleteHook(id, link, n) {
      return asOwner(id, link, (tx) => tx.delete(hooksAt(id).doc(String(n))))
    },
    adjustIfKept,
  }
}

export type { Hook, ShareMode, ShareRecord, ShareSummary, ShareStore, TeamPublish, TeamVersion, Watcher }
