import type { ShareDb } from '../shareDb.ts'

/**
 * What a live session asks of the database: the face the records use, and a watch on one document. Like `shareDb.ts`,
 * this file has no Google imports: the page's build brings `shareDb.ts` in and has no server packages.
 */
export type LiveDb = ShareDb & {
  /**
   * Calls `onData` with the whole document as it is now, and again after every change of it, or with `null` when there
   * is no such document. A Firestore listener cannot ask for some of a document's fields, so nothing smaller is offered:
   * a watched document is kept small by what writes it. An update can be skipped where a later one follows at once.
   * `onLost` is called once when the watch has failed for good and will deliver nothing more; whatever relied on it
   * must stop rather than go on with what it last saw. Returns what stops the watch.
   */
  watch(collection: string, id: string, onData: (data: Record<string, unknown> | null) => void, onLost: (error: unknown) => void): () => void
}
