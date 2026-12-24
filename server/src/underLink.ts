import type { ShareRecord } from './records.ts'
import type { ShareDb, ShareDoc, ShareTransaction } from './shareRecords.ts'
import { belongsTo } from './shareDocs.ts'

/*
 * What a team link keeps under it: its versions, its watchers and its chat channels. Each carries the expiry its link
 * had when it was written, and the TTL policy takes it when that time passes. A publish moves the link's expiry, so
 * the publish moves theirs too, in its own transaction: a link that is still open keeps them. Threads are moved the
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

/**
 * Reads the versions, watchers and channels that a publish may move: only those that belong to the link as it is in
 * the transaction, never one left by an earlier link under the same id. Each is read through the transaction, so one
 * that changes while the publish runs makes the publish run again instead of writing over the change. Call it before
 * the transaction's first write.
 */
export async function keptUnder(tx: ShareTransaction, db: ShareDb, id: string, link: ShareRecord, versions: readonly string[]): Promise<ShareDoc[]> {
  const mine = (data: Record<string, unknown> | undefined, writtenAt: string): boolean =>
    data !== undefined && belongsTo(link, data.linkMadeAt, data[writtenAt])
  /** Keeps, of the named documents, those of this link that are still there. */
  const ofThisLink = async (path: string, ids: readonly string[], writtenAt: string): Promise<ShareDoc[]> => {
    const docs = ids.map((one) => db.collection(path).doc(one))
    const rows = docs.length === 0 ? [] : await tx.getAll(...docs, { fieldMask: ['linkMadeAt', writtenAt] })
    return rows.flatMap((row) => (mine(row.data(), writtenAt) ? [db.collection(path).doc(row.id)] : []))
  }
  /**
   * A link keeps no list of its watchers or its channels, so their ids are read first, beside the transaction. One
   * added while the publish runs is not among them: it keeps the expiry the link had, and the next publish moves it.
   */
  const listed = async (sub: string, writtenAt: string): Promise<ShareDoc[]> => {
    const path = `shares/${id}/${sub}`
    const asked = await db.collection(path).get()
    // Each snapshot is asked through itself: `data()` is a method of the snapshot, not a function apart from it.
    return ofThisLink(path, asked.docs.filter((one) => mine(one.data(), writtenAt)).map((one) => one.id), writtenAt)
  }
  const [keptVersions, watchers, channels] = await Promise.all([
    ofThisLink(`shares/${id}/versions`, versions, 'publishedAt'),
    listed('watchers', 'since'),
    listed('hooks', 'createdAt'),
  ])
  return [...keptVersions, ...watchers, ...channels]
}

/** Moves what `keptUnder` read to the link's new expiry. Call it after every refusal, so a publish that is not made moves nothing. */
export function renewKept(tx: ShareTransaction, kept: readonly ShareDoc[], expiresAt: Date): void {
  for (const doc of kept) tx.update(doc, { expiresAt })
}
