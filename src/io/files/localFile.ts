import { MAX_RESOURCE_FILE_BYTES } from '../resources/resourceFile.ts'
import type { FileProvider, FileRef, Opened, Problem, Written } from './types.ts'

/*
 * Opening and saving back to a file on this computer through the browser's File System Access API
 * (Chrome and Edge). Handles cannot be kept in localStorage, so they live in memory for the visit;
 * after a reload a save sees the handle is missing and tells the person so.
 */

/** The parts of the File System Access API used here, typed here because the DOM library may not have them. */
export type Pickers = {
  showOpenFilePicker?: (options: object) => Promise<FileHandle[]>
  showSaveFilePicker?: (options: object) => Promise<FileHandle>
}

export type FileHandle = {
  name: string
  getFile: () => Promise<File>
  createWritable: () => Promise<{ write: (text: string) => Promise<void>; close: () => Promise<void> }>
}

const JSON_TYPES = [{ description: 'Diagram file', accept: { 'application/json': ['.json'] } }]

/** A provider that opens and writes diagram files on this computer. `pickers` defaults to `globalThis`. */
export function localFileProvider(pickers: Pickers = globalThis as unknown as Pickers): FileProvider {
  const handles = new Map<string, FileHandle>()

  return {
    id: 'local',
    label: 'this computer',

    available: () => typeof pickers.showOpenFilePicker === 'function' && typeof pickers.showSaveFilePicker === 'function',

    holds: (ref) => handles.has(ref.id),

    async open(): Promise<Opened> {
      if (typeof pickers.showOpenFilePicker !== 'function') return { ok: false, problem: 'unknown' }
      try {
        const chosen = await pickers.showOpenFilePicker({ multiple: false, types: JSON_TYPES })
        const [handle] = chosen
        if (!handle) return { ok: false, problem: 'cancelled' }
        const file = await handle.getFile()
        // Refused before its text is read, so an oversized file is never held in memory.
        if (file.size > MAX_RESOURCE_FILE_BYTES) return { ok: false, problem: 'large' }
        const text = await file.text()
        const id = randomId()
        handles.set(id, handle)
        return {
          ok: true,
          ref: { provider: 'local', id, name: handle.name, version: String(file.lastModified) },
          text,
        }
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },

    async save(ref: FileRef, text: string, force = false): Promise<Written> {
      const handle = handles.get(ref.id)
      if (!handle) return { ok: false, problem: 'gone' }
      try {
        if (!force && ref.version !== null) {
          const current = await handle.getFile()
          if (String(current.lastModified) !== ref.version) return { ok: false, problem: 'conflict' }
        }
        await writeText(handle, text)
        const updated = await handle.getFile()
        return {
          ok: true,
          ref: { provider: 'local', id: ref.id, name: handle.name, version: String(updated.lastModified) },
        }
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },

    async saveAs(suggested: string, text: string): Promise<Written> {
      if (typeof pickers.showSaveFilePicker !== 'function') return { ok: false, problem: 'unknown' }
      try {
        const suggestedName = /\.json$/i.test(suggested) ? suggested : `${suggested}.json`
        const handle = await pickers.showSaveFilePicker({ suggestedName, types: JSON_TYPES })
        await writeText(handle, text)
        const saved = await handle.getFile()
        const id = randomId()
        handles.set(id, handle)
        return {
          ok: true,
          ref: { provider: 'local', id, name: handle.name, version: String(saved.lastModified) },
        }
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },
  }
}

async function writeText(handle: FileHandle, text: string): Promise<void> {
  const writable = await handle.createWritable()
  await writable.write(text)
  await writable.close()
}

function problemOf(error: unknown): Problem {
  const name = typeof error === 'object' && error !== null && 'name' in error ? (error as { name?: unknown }).name : null
  if (name === 'AbortError') return 'cancelled'
  if (name === 'NotAllowedError') return 'denied'
  if (name === 'NotFoundError') return 'gone'
  return 'unknown'
}

function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
