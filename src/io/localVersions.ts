import type { Model } from '../model/types.ts'
import { clearVersionMissed, markVersionMissed } from './versionMissed.ts'
import type { Saved, StoredDiagram } from './storage.ts'

export type LocalVersion = {
  id: string
  kind: 'named' | 'automatic' | 'backup'
  label: string
  at: number
  model: Model
}

const interval = 10 * 60 * 1000
const automaticsKept = 20
const backupsKept = 5
const recent = new Map<string, number>()
const storeName = 'diagrams'

/** Takes one version out of a diagram's history by id and leaves every other row as it is. */
export function removeVersion(id: string, versionId: string) {
  return historyFor(id, rows => rows.some(row => row.id === versionId) ? rows.filter(row => row.id !== versionId) : rows)
}

/** Keeps the newest backups now that a restore has happened. */
export function trimBackups(id: string) {
  return historyFor(id, trimmedBackups)
}

/** Named versions never age out. Backups bypass the autosave interval, even during a burst of restores. */
export function withVersion(rows: LocalVersion[], entry: LocalVersion): LocalVersion[] {
  // The newest backup already holding this drawing, no row is written again: a retry after a refused library
  // write, or an Undo back to that drawing, adds nothing, and the restore then has nothing of its own to take out.
  if (entry.kind === 'backup' && rows[0]?.kind === 'backup' && JSON.stringify(rows[0].model) === JSON.stringify(entry.model)) return rows
  if (entry.kind === 'automatic' && rows[0] && (
    entry.at - rows[0].at < interval || JSON.stringify(rows[0].model) === JSON.stringify(entry.model)
  )) return rows
  // A backup is trimmed only once its restore has happened (trimBackups). Until then nothing older goes,
  // so a restore that does not happen costs no version.
  let automatics = 0
  return [entry, ...rows].filter(row => row.kind !== 'automatic' || ++automatics <= automaticsKept)
}

/** The newest backups and every other row, once a restore has happened. */
export function trimmedBackups(rows: LocalVersion[]): LocalVersion[] {
  let backups = 0
  return rows.filter(row => row.kind !== 'backup' || ++backups <= backupsKept)
}

const recoveryPeriod = 7 * 24 * 60 * 60 * 1000
let lastCleanup = 0

// Isolate history from localStorage and diagram exports. Read and write within the same
// transaction so simultaneous edits in two tabs cannot drop a named version.
function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, result: (value: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sruja-local-versions', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction(storeName, mode)
        let value: T
        tx.onabort = () => reject(tx.error)
        tx.oncomplete = () => resolve(value)
        run(tx.objectStore(storeName), result => { value = result })
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

function historyFor(key: string, update?: (rows: LocalVersion[]) => LocalVersion[]) {
  return transaction<LocalVersion[]>(update ? 'readwrite' : 'readonly', (store, result) => {
    const read = store.get(key)
    read.onsuccess = () => {
      const before: LocalVersion[] = read.result ?? []
      const after = update ? update(before) : before
      if (after !== before) store.put(after, key)
      result(after)
    }
  })
}

// Deletion is undoable. Keep small expiry markers under array keys, separate from the
// string diagram IDs, so cleanup never has to read the drawings themselves.
function updateRetention(removed: string[], added: string[], saved: Saved) {
  const now = Date.now()
  const sweep = now - lastCleanup >= 24 * 60 * 60 * 1000
  if (!removed.length && !added.length && !sweep) return
  if (sweep) lastCleanup = now
  void transaction<void>('readwrite', (store, done) => {
    for (const id of removed) store.put(now + recoveryPeriod, ['removed', id])
    for (const id of added) store.delete(['removed', id])
    if (sweep) {
      const markers = store.openCursor(IDBKeyRange.bound(['removed'], ['removed', []]))
      markers.onsuccess = () => {
        const cursor = markers.result
        if (!cursor) return
        if (cursor.value <= now && Array.isArray(cursor.key)) {
          const id = cursor.key[1] as string
          if (!saved.diagrams.some(d => d.id === id)) store.delete(id)
          cursor.delete()
        }
        cursor.continue()
      }
    }
    done()
  }).catch(() => {})
}

export function localVersions(id: string) {
  return historyFor(id)
}

/** Writes one version and returns the diagram's versions, the new one first when it was written. */
async function write(id: string, entry: LocalVersion): Promise<LocalVersion[]> {
  const rows = await historyFor(id, before => withVersion(before, entry))
  clearVersionMissed(id)
  if (rows[0]) recent.set(id, rows[0].at)
  return rows
}

export async function saveVersion(id: string, model: Model, kind: LocalVersion['kind'], name = '') {
  const label = kind === 'named' ? name.trim() : kind === 'backup' ? 'Before restore' : 'Automatic save'
  if (!id || !label || label.length > 80) throw new Error('Enter a version name of up to 80 characters.')
  const at = Date.now()
  return write(id, { id: newVersionId(at), at, kind, label, model })
}

/**
 * The backup a restore takes before it changes anything. Returns the row it wrote, or undefined when the newest
 * backup already holds this drawing, so the restore knows whether there is a row of its own to take back out.
 */
export async function saveRestoreBackup(id: string, model: Model): Promise<LocalVersion | undefined> {
  if (!id) throw new Error('A version needs its diagram.')
  const at = Date.now()
  const entry: LocalVersion = { id: newVersionId(at), at, kind: 'backup', label: 'Before restore', model }
  const rows = await write(id, entry)
  return rows[0]?.id === entry.id ? entry : undefined
}

function newVersionId(at: number): string {
  return 'local:' + at.toString(36) + '-' + Math.random().toString(36).slice(2)
}

function recordChange(before: StoredDiagram, next: StoredDiagram) {
  if (!before.model.nodes.length || before.model === next.model || Date.now() - (recent.get(before.id) ?? 0) < interval) return
  if (JSON.stringify(before.model) === JSON.stringify(next.model)) return
  // The normal save stays independent of history storage.
  void saveVersion(before.id, before.model, 'automatic').catch(() => {
    markVersionMissed(before.id)
    recent.set(before.id, Date.now())
  })
}

/** Capture the last saved drawing before an edit. Browser privacy settings may deny IndexedDB access. */
export function trackVersions(previous: Saved | null, saved: Saved) {
  if (!previous || typeof window === 'undefined') return
  const current = new Map(saved.diagrams.map(d => [d.id, d]))
  const removed: string[] = []
  for (const before of previous.diagrams) {
    const next = current.get(before.id)
    if (next) recordChange(before, next)
    else {
      recent.delete(before.id)
      removed.push(before.id)
    }
    current.delete(before.id)
  }
  updateRetention(removed, [...current.keys()], saved)
}
