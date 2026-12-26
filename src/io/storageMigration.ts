import { migrateToSystems } from './migrate.ts'
import type { MigrationReport } from './migrate.ts'
import type { StorageLike, SavedV2, Unpacked, CommitMigration } from './storage.ts'

/** Where a migrated save is copied before anything is written, so a migration that goes wrong loses nothing. */
export const BACKUP_PREFIX = 'sruja.backup.'

/** Says that the diagrams were gathered into systems and the report has not been shown yet, so it is shown once. */
export const MIGRATED_FLAG = 'sruja.migrated-report-pending'

/** What is said when the diagrams could not be gathered into systems, so they stay as they were. */
export const NOT_MOVED = 'The diagrams could not be gathered into systems, so they are kept as they were. Nothing is lost.'

/** How long the save a migration replaced is kept: a month, or until the report is dismissed (the change, migration). */
const BACKUP_KEEP = 30 * 24 * 60 * 60 * 1000

/** Storage can be full, or refuse a write, as a private mode may. The app still works; it just does not remember. */
export function safely<T>(attempt: () => T): T | null {
  try {
    return attempt()
  } catch {
    return null
  }
}

/**
 * The report a migration left to be shown once, with the moment it happened. Nothing when there is
 * none, or when what the flag holds is not a report.
 */
export function pendingMigrationReport(store: StorageLike): { at: number; report: MigrationReport } | null {
  let raw: string | null
  try {
    raw = store.getItem(MIGRATED_FLAG)
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    const read = JSON.parse(raw) as { at?: unknown; report?: MigrationReport }
    if (typeof read.at !== 'number' || !Array.isArray(read.report?.systems) || !Array.isArray(read.report.dropped)) return null
    return { at: read.at, report: read.report }
  } catch {
    return null
  }
}

/**
 * Done with the report: the flag goes, and so does the backup the migration kept at that very
 * moment — the one that can be named as belonging to it. Every other backup keeps its own thirty
 * days (the change, migration).
 */
export function dismissMigrationReport(store: StorageLike): void {
  const pending = pendingMigrationReport(store)
  try {
    store.removeItem(MIGRATED_FLAG)
    if (pending !== null) store.removeItem(`${BACKUP_PREFIX}2.${pending.at}`)
  } catch {
    // A storage that refuses the letting-go keeps the flag.
  }
}

/** Startup validation and an early library read can both prepare the same migration. */
export function keepMigrationBackup(storage: StorageLike, raw: string, report?: MigrationReport): boolean {
  let at = Date.now()
  // A recovery backup must survive dismissal of a report prepared by an earlier read.
  if (!report && pendingMigrationReport(storage)?.at === at) at += 1
  if (!safely(() => {
    storage.setItem(`${BACKUP_PREFIX}2.${at}`, raw)
    return true
  })) return false
  if (report) safely(() => storage.setItem(MIGRATED_FLAG, JSON.stringify({ at, report })))
  return true
}

/**
 * Gathers a save from before systems into systems: the original text is kept under a backup key first, so a move that
 * goes wrong leaves the save as it was (the change, migration). Says the report has not been shown yet, so it is shown
 * once. Nothing here runs where no storage is handed in — reading the way back, or a test.
 */
export function movedIntoSystems(
  view: SavedV2, raw: string, storage?: StorageLike, deferMigration?: (commit: CommitMigration) => void,
): Unpacked {
  try {
    const { saved, report } = migrateToSystems(view)
    if (storage !== undefined) {
      const commit = (showReport: boolean) => keepMigrationBackup(storage, raw, showReport ? report : undefined)
      if (deferMigration) deferMigration(commit)
      else if (!commit(true)) return { unreadable: raw, error: NOT_MOVED }
    }
    return { saved }
  } catch (error) {
    console.error('The move of the diagrams into systems did not go through, so the save stays as it was.', error)
    return { unreadable: raw, error: NOT_MOVED }
  }
}

/** Lets go of the backups a migration kept longer than a month. Where the storage cannot say what it holds, nothing is let go. */
export function pruneBackups(storage: StorageLike): void {
  if (storage.keys === undefined) return
  const cutoff = Date.now() - BACKUP_KEEP
  for (const key of storage.keys()) {
    if (!key.startsWith(BACKUP_PREFIX)) continue
    const savedAt = Number(key.slice(BACKUP_PREFIX.length + 2))
    if (Number.isFinite(savedAt) && savedAt < cutoff) safely(() => storage.removeItem(key))
  }
}
