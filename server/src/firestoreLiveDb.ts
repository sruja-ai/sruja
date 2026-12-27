import type { Firestore } from '@google-cloud/firestore'
import { faultText } from './http.ts'
import type { LiveDb } from './live/liveDb.ts'
import { firestoreShareDb } from './firestoreShareDb.ts'

/**
 * Returns `db` as the live sessions' face of Firestore: the face the records use, and a watch on one document. A
 * Firestore listener cannot ask for some of a document's fields, so the fields named are ignored here: the session
 * document is kept small for this, with its snapshot in a document of its own. This version of the library delivers
 * only snapshots Firestore has confirmed to every instance, never this client's own writes before that.
 */
export function firestoreLiveDb(db: Firestore): LiveDb {
  return {
    ...firestoreShareDb(db),
    watch(collection, id, _fields, onData) {
      return db.collection(collection).doc(id).onSnapshot(
        (snapshot) => onData(snapshot.exists ? (snapshot.data() as Record<string, unknown>) : null),
        (error) => {
          // Firestore tries a watch again by itself. What was missed is covered by the ring of changes, or a snapshot.
          console.error('live watch fault', faultText(error))
        },
      )
    },
  }
}
