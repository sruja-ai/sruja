import type { Firestore } from '@google-cloud/firestore'
import { stampOf, type LiveDb } from './live/liveDb.ts'
import { firestoreShareDb } from './firestoreShareDb.ts'

/**
 * Returns `db` as the live sessions' face of Firestore: the face the records use, and a watch on one document. A
 * Firestore listener cannot ask for some of a document's fields, so the whole document is passed on, and the session
 * keeps what is watched small. This version of the library delivers only snapshots Firestore has confirmed to every
 * instance, never this client's own writes before that. Its error callback is final: the library calls it once when the
 * listen has failed or been cancelled and never calls the other again, so it is passed on as the watch being lost.
 */
export function firestoreLiveDb(db: Firestore): LiveDb {
  return {
    ...firestoreShareDb(db),
    watch(collection, id, onData, onLost) {
      return db.collection(collection).doc(id).onSnapshot(
        // The version is the document's time of update, or, where there is no document, the time of the read that
        // found none: by it the sessions tell an old delivery from a new one, whatever order they arrive in.
        (snapshot) => onData(snapshot.exists ? (snapshot.data() as Record<string, unknown>) : null, stampOf(snapshot.updateTime ?? snapshot.readTime)),
        // The error is passed on as it came: the sessions say what they lost and end what relied on it.
        (error) => onLost(error),
      )
    },
  }
}
