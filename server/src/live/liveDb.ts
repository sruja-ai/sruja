import type { ShareDb } from '../shareDb.ts'

/**
 * What a live session asks of the database: the face the records use, and a watch on one document. Like `shareDb.ts`,
 * this file has no Google imports: the page's build brings `shareDb.ts` in and has no server packages.
 */
export type LiveDb = ShareDb & {
  /**
   * Calls `onData` with the document's named fields as they are now, and again after every change of it, or with
   * `null` when there is no such document. An update can be skipped where a later one follows at once. Returns what
   * stops the watch.
   */
  watch(collection: string, id: string, fields: readonly string[], onData: (data: Record<string, unknown> | null) => void): () => void
}
