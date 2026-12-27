import { isRecord, isText } from '../../model/guards.ts'
import { pageStorage } from '../storage.ts'
import type { StorageLike } from '../storage.ts'
import type { FileRef, ProviderId } from './types.ts'

/*
 * What this browser remembers of the files diagrams came from: for each diagram, the provider and
 * file it is linked to. Kept beside the diagrams and apart from them, as shares are.
 */

/** Where the linked files are kept, beside the diagrams and apart from them. */
export const FILES_KEY = 'sruja:files'

type Book = Record<string, FileRef>

/** The file a diagram is linked to, or null where none is or what was kept is not whole. */
export function fileOf(diagramId: string, storage: StorageLike = pageStorage()): FileRef | null {
  return read(storage)[diagramId] ?? null
}

/** Remembers the file a diagram is linked to, in place of any it had. Says whether the browser kept it. */
export function noteFile(diagramId: string, ref: FileRef, storage: StorageLike = pageStorage()): boolean {
  return write(storage, { ...read(storage), [diagramId]: ref })
}

/** Forgets the file a diagram is linked to. The file itself is left where it is. */
export function forgetFile(diagramId: string, storage: StorageLike = pageStorage()): void {
  const book = read(storage)
  delete book[diagramId]
  write(storage, book)
}

function read(storage: StorageLike): Book {
  let parsed: unknown
  try {
    parsed = JSON.parse(storage.getItem(FILES_KEY) ?? '{}')
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  return Object.fromEntries(
    Object.entries(parsed).flatMap(([diagramId, value]) => {
      const ref = asRef(value)
      return ref ? [[diagramId, ref]] : []
    }),
  )
}

function write(storage: StorageLike, book: Book): boolean {
  try {
    storage.setItem(FILES_KEY, JSON.stringify(book))
    return true
  } catch {
    return false
  }
}

function isProviderId(value: unknown): value is ProviderId {
  return value === 'local' || value === 'drive' || value === 'link'
}

function asRef(value: unknown): FileRef | null {
  if (!isRecord(value)) return null
  if (!isProviderId(value.provider) || !isText(value.id) || !isText(value.name)) return null
  if (value.id.length === 0 || value.name.length === 0) return null
  const version = value.version === undefined ? null : value.version
  if (version !== null && !isText(version)) return null
  return { provider: value.provider, id: value.id, name: value.name, version }
}
