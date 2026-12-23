import type { Firestore } from '@google-cloud/firestore'
import type { ShareDb } from './shareRecords.ts'

/** Returns `db` as the part of Firestore `shareRecords` uses. Firestore's own overloads do not match it by type, and `shareRecords.ts` must not import them. */
export const firestoreShareDb = (db: Firestore): ShareDb => db as unknown as ShareDb
