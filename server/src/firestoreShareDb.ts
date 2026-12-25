import { FieldValue, type Firestore } from '@google-cloud/firestore'
import type { ShareDb } from './shareDb.ts'

/** Returns `db` as the part of Firestore `shareRecords` uses. Firestore's own overloads do not match it by type, and `shareRecords.ts` must not import them. */
export function firestoreShareDb(db: Firestore): ShareDb {
  const client = db as unknown as Omit<ShareDb, 'deleteField'>
  return {
    deleteField: FieldValue.delete(),
    collection: (name) => client.collection(name),
    collectionGroup: (name) => client.collectionGroup(name),
    getAll: (...args) => client.getAll(...args),
    runTransaction: (change) => client.runTransaction(change),
  }
}
