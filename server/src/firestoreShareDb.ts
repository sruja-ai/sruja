import { AggregateField, FieldValue, type DocumentReference, type Firestore, type Timestamp } from '@google-cloud/firestore'
import { isChangedSince, type ShareDb, type ShareDoc, type ShareProjection, type ShareTransaction } from './shareDb.ts'

/** Returns `db` as the part of Firestore `shareRecords` uses. Firestore's own overloads do not match it by type, and `shareRecords.ts` must not import them. */
export function firestoreShareDb(db: Firestore): ShareDb {
  const client = db as unknown as Omit<ShareDb, 'deleteField'>
  return {
    deleteField: FieldValue.delete(),
    increment: (delta) => FieldValue.increment(delta),
    collection: (name) => {
      const col = db.collection(name)
      const wrapped = client.collection(name)
      return {
        doc: (id) => wrapped.doc(id),
        get: () => wrapped.get(),
        select: (...fields) => wrapped.select(...fields),
        where: (field, op, value) => wrapped.where(field, op, value),
        sum: async (field) => {
          const snap = await col.aggregate({ total: AggregateField.sum(field) }).get()
          const total = snap.data().total
          return typeof total === 'number' && Number.isFinite(total) && total > 0 ? total : 0
        },
      }
    },
    collectionGroup: (name) => client.collectionGroup(name),
    getAll: (...args) => client.getAll(...args),
    runTransaction: (change, hint) => hint === 'single-read'
      ? conditionalWrite(db, change, () => client.runTransaction(change))
      : client.runTransaction(change),
  }
}

// A group opening the same link across instances can deadlock on read locks while
// upgrading them to writes. Read without a lock and guard the entire batch with
// the document's update time. Any additional reads require a normal transaction.
async function conditionalWrite<T>(db: Firestore, change: (tx: ShareTransaction) => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  const unsupported = Symbol()
  const retryNormally = (): never => { throw unsupported }
  const reference = (doc: ShareDoc) => doc as unknown as DocumentReference
  for (let attempt = 0; attempt < 12; attempt++) {
    const batch = db.batch()
    let root: DocumentReference | undefined
    let stamp: Timestamp | undefined
    let guarded = false
    function get(doc: ShareDoc): ReturnType<ShareDoc['get']>
    function get(query: ShareProjection): Promise<never>
    async function get(doc: ShareDoc | ShareProjection) {
      if (root || !('set' in doc)) return retryNormally()
      root = reference(doc)
      const snapshot = await root.get()
      stamp = snapshot.updateTime
      return snapshot
    }
    const tx: ShareTransaction = {
      get,
      getAll: retryNormally,
      async delete(doc) {
        // The root update guards the entire batch, including removal of its dependent snapshot.
        if (!guarded || root?.isEqual(reference(doc))) return retryNormally()
        batch.delete(reference(doc))
      },
      update(doc, data) {
        if (!root || !stamp || guarded || !root.isEqual(reference(doc))) return retryNormally()
        batch.update(root, data, { lastUpdateTime: stamp })
        guarded = true
      },
      async set(doc, data) {
        if (!guarded || root?.isEqual(reference(doc))) return retryNormally()
        batch.set(reference(doc), data)
      },
    }
    let result: T
    try {
      result = await change(tx)
    } catch (error) {
      if (error === unsupported) return fallback()
      throw error
    }
    if (!guarded) return result
    try {
      await batch.commit()
      return result
    } catch (error) {
      // A retried batch may conflict with its own commit. The callback must recognize prior success.
      if (!isChangedSince(error)) throw error
      await new Promise(resolve => setTimeout(resolve, Math.random() * Math.min(100, 4 * 2 ** attempt)))
    }
  }
  return fallback()
}
