import type { ShareDb } from '../shareDb.ts'

/**
 * What a live session asks of the database: the face the records use, and a watch on one document. Like `shareDb.ts`,
 * this file has no Google imports: the page's build brings `shareDb.ts` in and has no server packages.
 */
export type LiveDb = ShareDb & {
  /**
   * Calls `onData` with the whole document as it is now, and again after every change of it, or with `null` when there
   * is no such document, each with the version it holds (see `stampOf`). A Firestore listener cannot ask for some of a
   * document's fields, so nothing smaller is offered: a watched document is kept small by what writes it. An update can
   * be skipped where a later one follows at once, so what arrives is never assumed to be the latest. `onLost` is called
   * once when the watch has failed for good and will deliver nothing more; whatever relied on it must stop rather than
   * go on with what it last saw. Returns what stops the watch.
   */
  watch(collection: string, id: string, onData: (data: Record<string, unknown> | null, version: string) => void, onLost: (error: unknown) => void): () => void
}

/**
 * The place of a Firestore snapshot in time, as text that sorts in that order: twelve digits of seconds, then nine
 * digits of nanoseconds. A timestamp carries both (public `seconds`/`nanoseconds` or internal `_seconds`/`_nanoseconds`);
 * anything else with a date is read to the millisecond. `''` where there is nothing to read, which sorts before every
 * version. Two snapshots of one document are compared by this and not by which arrived first: a delivery held on the
 * way is older than a read that went past it.
 */
export function stampOf(value: unknown): string {
  if (typeof value !== 'object' || value === null) return ''
  const raw = value as { seconds?: unknown; nanoseconds?: unknown; _seconds?: unknown; _nanoseconds?: unknown; toDate?: unknown }
  const sec = typeof raw.seconds === 'number' ? raw.seconds : raw._seconds
  const nano = typeof raw.nanoseconds === 'number' ? raw.nanoseconds : raw._nanoseconds
  if (typeof sec === 'number' && typeof nano === 'number' && Number.isFinite(sec) && Number.isFinite(nano)) {
    return `${String(Math.floor(sec)).padStart(12, '0')}.${String(Math.floor(nano)).padStart(9, '0')}`
  }
  if (typeof raw.toDate === 'function') {
    const ms = (raw.toDate as () => Date).call(value).getTime()
    if (!Number.isFinite(ms)) return ''
    return `${String(Math.floor(ms / 1000)).padStart(12, '0')}.${String((((ms % 1000) + 1000) % 1000) * 1_000_000).padStart(9, '0')}`
  }
  return ''
}

/** Whether a snapshot of version `version` says something the snapshot `known` did not: the empty version knows nothing. Versions are compared, never the order of arrival. */
export const isNewer = (version: string, known: string): boolean => version > known
