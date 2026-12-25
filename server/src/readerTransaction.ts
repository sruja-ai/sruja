import { mayRead } from './accessRules.ts'
import type { LinkIdentity, ShareRecord } from './records.ts'
import { fromData, isLive, isSameLink } from './shareDocs.ts'
import type { ShareDb, ShareTransaction } from './shareRecords.ts'

type Fields = Record<string, unknown>

/** What a change made as a reader of the link does, given the link as it is in the transaction, its document's data and the time. */
export type ReaderChange<T> = (tx: ShareTransaction, current: ShareRecord, data: Fields, now: Date) => Promise<T>

/**
 * Runs `change` only for someone who may read the link as it is in the transaction: it can have stopped, have been made
 * again under the same id, or have been closed to them since the request was let in. Returns false, and writes nothing,
 * where they may not.
 */
export function withReader<T>(db: ShareDb, clock: () => Date, id: string, link: LinkIdentity, uid: string, change: ReaderChange<T>): Promise<T | false> {
  return db.runTransaction(async (tx) => {
    const data = (await tx.get(db.collection('shares').doc(id))).data?.()
    const now = clock()
    if (!data || !isSameLink(data, link) || !isLive(data, now)) return false
    const current = fromData(id, data)
    if (!mayRead(current, uid)) return false
    return change(tx, current, data, now)
  })
}
