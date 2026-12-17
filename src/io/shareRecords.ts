import { isRecord, isText } from '../model/guards.ts'
import { KEY_AS_LINK } from './shareCrypto.ts'
import { SHARE_ID, SHARE_WORD } from './shareProtocol.ts'
import { pageStorage } from './storage.ts'
import type { StorageLike } from './storage.ts'

/*
 * What this browser remembers of the links it made: for each diagram, the share it was given. With it
 * a link can be shown again, and the share behind it replaced or ended. None of it is stored in the
 * diagram's file.
 */

/** The storage key the share records live under, beside the saved diagrams. */
export const SHARES_KEY = 'sruja:shares'

export type ShareRecord = {
  /** The share's name, as it stands in the link. */
  id: string
  /** The key, as it stands in the link. */
  key: string
  /** The word that lets the share be replaced or taken away. It goes to the share service, and never into a link. */
  word: string
  /** When the link stops working. */
  expiresAt: string
  /** A short mark of what was shared, to tell whether the diagram has changed since. */
  of: string
}

type Book = Record<string, ShareRecord>

/** Returns the share a diagram was given, or null when there is none or the record is incomplete. */
export function shareOf(diagram: string, storage: StorageLike = pageStorage()): ShareRecord | null {
  return read(storage)[diagram] ?? null
}

/** Stores the share for a diagram, replacing any previous one. Returns whether the browser kept it (storage can refuse). */
export function noteShare(diagram: string, record: ShareRecord, storage: StorageLike = pageStorage()): boolean {
  return write(storage, { ...read(storage), [diagram]: record })
}

/** Removes the record for a diagram; the share on the service stays (ending it is a separate call). */
export function forgetShare(diagram: string, storage: StorageLike = pageStorage()): void {
  const book = read(storage)
  delete book[diagram]
  write(storage, book)
}

/** Forgets the note this browser kept of a share, by the share's own id, wherever it stood. */
export function forgetShareOfShare(shareId: string, storage: StorageLike = pageStorage()): void {
  const book = read(storage)
  const owner = Object.entries(book).find(([, record]) => record.id === shareId)
  if (owner === undefined) return
  delete book[owner[0]]
  write(storage, book)
}

/**
 * A short mark of a text: the same for the same text, and different for one that changed. It tells two versions of a
 * diagram apart. It hides nothing, and is not meant to.
 */
export function shareDigest(text: string): string {
  let sum = 0x811c9dc5
  for (let at = 0; at < text.length; at++) {
    sum ^= text.charCodeAt(at)
    sum = Math.imul(sum, 0x01000193) >>> 0
  }
  return `${text.length.toString(36)}-${sum.toString(36)}`
}

function read(storage: StorageLike): Book {
  let parsed: unknown
  try {
    parsed = JSON.parse(storage.getItem(SHARES_KEY) ?? '{}')
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  // What is kept is read back without being trusted, as a file is: one entry that is not whole takes nothing from the rest.
  return Object.fromEntries(Object.entries(parsed).flatMap(([diagram, value]) => (isRecord(value) && whole(value) ? [[diagram, value as ShareRecord]] : [])))
}

function write(storage: StorageLike, book: Book): boolean {
  try {
    storage.setItem(SHARES_KEY, JSON.stringify(book))
    return true
  } catch {
    return false
  }
}

function whole(value: Record<string, unknown>): boolean {
  return (
    isText(value.id) &&
    SHARE_ID.test(value.id) &&
    isText(value.key) &&
    KEY_AS_LINK.test(value.key) &&
    typeof value.word === 'string' &&
    SHARE_WORD.test(value.word) &&
    isText(value.expiresAt) &&
    isText(value.of)
  )
}
