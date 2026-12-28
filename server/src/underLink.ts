import { currentBinding } from './teamsReviewer.ts'
import { mayRead } from './accessRules.ts'
import type { ShareRecord } from './records.ts'
import type { ShareDb, ShareDoc, ShareTransaction } from './shareDb.ts'
import { belongsTo, when } from './shareDocs.ts'

/*
 * What a team link keeps under it: its versions, its watchers, its chat channels and its reviews. Each carries the expiry its
 * link had when it was written, and the TTL policy takes it when that time passes. A publish moves the link's expiry, so
 * the publish moves theirs too, in its own transaction: a link that is still open keeps what is under it. Threads are moved the
 * same way, in `feedbackRecords.ts`.
 *
 * Nothing here says who may publish. `publishVersion` has settled that by the time anything is written, and the link
 * handed in is the one it read inside its own transaction.
 */

/**
 * The versions a publish moves to its link's new expiry: those still kept before it, other than the one it prunes and
 * the one it writes itself as a baseline. Their ids are `String(n)`, so they are known without asking the database.
 */
export function keptVersions(previousN: number, keep: number, baseline: number | undefined): string[] {
  const lowest = Math.max(1, previousN + 2 - keep)
  return Array.from({ length: Math.max(0, previousN - lowest + 1) }, (_, at) => lowest + at)
    .filter((one) => one !== baseline)
    .map(String)
}

type KeptUnder = { bindings: { doc: ShareDoc; expiresAt: Date }[]; versions: ShareDoc[]; watchers: ShareDoc[]; channels: ShareDoc[]; reviews: { doc: ShareDoc; expiresAt: Date }[] }

/**
 * Reads the versions, watchers, channels and reviews that a publish may move: only those that belong to the link as it is in
 * the transaction, never one left by an earlier link under the same id. Each is read through the transaction, so one
 * that changes while the publish runs makes the publish run again instead of writing over the change. Call it before
 * the transaction's first write.
 */
export async function keptUnder(tx: ShareTransaction, db: ShareDb, id: string, link: ShareRecord, versions: readonly string[]): Promise<KeptUnder> {
  const mine = (data: Record<string, unknown> | undefined, writtenAt: string): boolean =>
    data !== undefined && belongsTo(link, data.linkMadeAt, data[writtenAt])
  /** Keeps, of the named documents, those of this link that are still there. */
  const ofThisLink = async (path: string, ids: readonly string[], writtenAt: string): Promise<ShareDoc[]> => {
    const docs = ids.map((one) => db.collection(path).doc(one))
    const rows = docs.length === 0 ? [] : await tx.getAll(...docs, { fieldMask: ['linkMadeAt', writtenAt] })
    return rows.flatMap((row) => (mine(row.data(), writtenAt) ? [db.collection(path).doc(row.id)] : []))
  }
  /** Query inside the transaction so concurrent additions participate in publish serialization. */
  const listed = async (sub: string, writtenAt: string): Promise<ShareDoc[]> => {
    const collection = db.collection(`shares/${id}/${sub}`)
    const asked = await tx.get(collection.select('linkMadeAt', writtenAt))
    return asked.docs.flatMap((row) => (mine(row.data(), writtenAt) ? [collection.doc(row.id)] : []))
  }
  const keptReviews = async () => {
    const collection = db.collection(`shares/${id}/reviews`)
    const asked = await tx.get(collection.select('linkMadeAt', 'askedAt', 'expiresAt'))
    return asked.docs.flatMap((row) => (mine(row.data(), 'askedAt') ? [{ doc: collection.doc(row.id), expiresAt: when(row.data().expiresAt) }] : []))
  }
  // Pending OAuth challenges keep their own short deadline. Only renew active bindings.
  const keptBindings = async () => {
    const install = link.teams
    if (!install || install.state !== 'active') return []
    const collection = db.collection(`shares/${id}/teamsBindings`)
    const rows = await tx.get(collection.select('linkMadeAt', 'boundAt', 'binding', 'expiresAt'))
    return rows.docs.flatMap((row) => {
      const data = row.data()
      if (!currentBinding(link, row.id, data) || !mayRead(link, row.id)) return []
      return [{ doc: collection.doc(row.id), expiresAt: when(data.expiresAt) }]
    })
  }
  const [keptVersions, watchers, channels, reviews, bindings] = await Promise.all([
    ofThisLink(`shares/${id}/versions`, versions, 'publishedAt'),
    listed('watchers', 'since'),
    listed('hooks', 'createdAt'),
    keptReviews(),
    keptBindings(),
  ])
  return { versions: keptVersions, watchers, channels, reviews, bindings }
}

/**
 * Moves what `keptUnder` read to the link's new expiry. Call it after every refusal, so a publish that is not made moves
 * nothing. A review whose own time has run out is left for the TTL policy, as a thread is: publishing to an expired link
 * starts with no reviews, whether or not the old ones are deleted yet.
 */
export function renewKept(tx: ShareTransaction, kept: KeptUnder, now: Date, expiresAt: Date, deleteField: unknown): void {
  const liveRecords = [...kept.reviews, ...kept.bindings].flatMap((one) => (one.expiresAt > now ? [one.doc] : []))
  for (const doc of [...kept.versions, ...kept.channels, ...liveRecords]) tx.update(doc, { expiresAt })
  // Remove the legacy watcher address in the same update, without reading it or replacing other fields.
  for (const doc of kept.watchers) tx.update(doc, { expiresAt, email: deleteField })
}
