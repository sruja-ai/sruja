import { pageStorage } from '../io/storage.ts'
import type { StoredDiagram, StorageLike } from '../io/storage.ts'

/*
 * What this browser last confirmed written to a diagram's linked file: the mark of each drawing the
 * write carried, kept beside the file links and apart from them. The link alone says where the file
 * is; this says whether what this browser has now is what the file was last told, so that the line
 * under the name says "Saved to" only of a write that covered it — and a browser autosave, which
 * keeps the diagram in this browser alone, never stands in for one.
 */

/** Where the confirmed writes are kept, beside the file links and apart from them. */
export const FILE_WRITES_KEY = 'sruja:fileWrites'

/** A diagram as the write carried it, less its place and its view: what the mark is taken over. */
type Written = { name: string; model: unknown }

/** The mark of what a write carried: a hash of the name and the drawing as they went out. */
export function digestOfWritten(diagram: Written): string {
  const text = JSON.stringify({ name: diagram.name, model: diagram.model })
  // FNV-1a, with the length beside it, so that endings and paddings cannot make one mark read as another.
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at++) {
    hash ^= text.charCodeAt(at)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${(hash >>> 0).toString(16)}:${text.length}`
}

/** What the marks of a write's diagrams say: each kept drawing named by its id. */
function marksOf(diagrams: readonly StoredDiagram[]): Record<string, string> {
  return Object.fromEntries(diagrams.map((one) => [one.id, digestOfWritten(one)]))
}

type Book = Record<string, Record<string, string>>

function read(storage: StorageLike): Book {
  let parsed: unknown
  try {
    parsed = JSON.parse(storage.getItem(FILE_WRITES_KEY) ?? '{}')
  } catch {
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null) return {}
  const book: Book = {}
  for (const [ownerId, marks] of Object.entries(parsed)) {
    if (typeof marks !== 'object' || marks === null) continue
    const whole: Record<string, string> = {}
    for (const [id, mark] of Object.entries(marks)) {
      if (typeof mark === 'string') whole[id] = mark
    }
    if (Object.keys(whole).length > 0) book[ownerId] = whole
  }
  return book
}

function write(storage: StorageLike, book: Book): boolean {
  try {
    storage.setItem(FILE_WRITES_KEY, JSON.stringify(book))
    return true
  } catch {
    return false
  }
}

/** Remembers the diagrams a confirmed write carried, in place of any marks of that file this browser had. */
export function noteFileWrite(ownerId: string, diagrams: readonly StoredDiagram[], storage: StorageLike = pageStorage()): boolean {
  const book = read(storage)
  book[ownerId] = marksOf(diagrams)
  return write(storage, book)
}

/** Forgets what was confirmed written for a diagram's file. The file itself is left where it is. */
export function forgetFileWrite(ownerId: string, storage: StorageLike = pageStorage()): void {
  const book = read(storage)
  delete book[ownerId]
  write(storage, book)
}

/** Whether the file's last confirmed write carried exactly the diagrams given — the same ones, each as it is named and drawn now. A drawing that moved on since, one that came or went, and an older record all say it did not. */
export function fileWriteConfirmed(ownerId: string, diagrams: readonly StoredDiagram[], storage: StorageLike = pageStorage()): boolean {
  const marks = read(storage)[ownerId]
  if (marks === undefined) return false
  const now = marksOf(diagrams)
  const had = Object.keys(marks)
  const has = Object.keys(now)
  return had.length === has.length && has.every((id) => marks[id] === now[id])
}

/** What the file's last confirmed write carried, by id, or null where nothing was confirmed. */
export function fileWriteOf(ownerId: string, storage: StorageLike = pageStorage()): Record<string, string> | null {
  return read(storage)[ownerId] ?? null
}
