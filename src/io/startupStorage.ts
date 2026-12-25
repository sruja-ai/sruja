import { EARLIER_KEY, NOT_MOVED, PREVIOUS_KEY, STORAGE_KEY, UNREADABLE_KEY, blocksInText, cacheSavedRead, pageStorage, parseSaved, saveSaved } from './storage.ts'
import type { CommitMigration, Saved, StorageLike } from './storage.ts'

function readStartupText(storage: StorageLike, key: string, fallback?: string): string | null {
  try {
    return storage.getItem(key) ?? (fallback === undefined ? null : storage.getItem(fallback))
  } catch {
    return null
  }
}

export function readStartupPrevious(storage: StorageLike): string | null {
  return readStartupText(storage, PREVIOUS_KEY, `${EARLIER_KEY}:previous`)
}

/**
 * Brings across what an earlier release kept, under the names this one uses. Each key is moved
 * once, and only where this release has nothing of its own, so nothing kept here is ever written
 * over. A key that cannot be written stays where it is, to be brought across the next time.
 */
export function adoptEarlierSave(storage: StorageLike = pageStorage()): void {
  const keys: readonly (readonly [earlier: string, now: string])[] = [
    [EARLIER_KEY, STORAGE_KEY],
    [`${EARLIER_KEY}:previous`, PREVIOUS_KEY],
    [`${EARLIER_KEY}:unreadable`, UNREADABLE_KEY],
  ]
  for (const [earlier, now] of keys) {
    try {
      const kept = storage.getItem(earlier)
      if (kept === null || storage.getItem(now) !== null) continue
      storage.setItem(now, kept)
      storage.removeItem(earlier)
    } catch {
      // Leave the earlier key in place if the browser refuses the move.
    }
  }
}

/** Thrown when another tab wrote a save while this page was starting from the one before it. */
export class SaveChangedError extends Error {
  constructor() {
    super('The saved diagrams changed while the page was starting.')
  }
}

/** Reads either generation of saved data without moving keys, pruning backups or saving a migration. */
export function readStartupSave(storage: StorageLike) {
  const read = () => readStartupText(storage, STORAGE_KEY, EARLIER_KEY)
  const raw = read()
  let commitMigration: CommitMigration | undefined
  const unpacked = parseSaved(raw, storage, (commit) => { commitMigration = commit })

  return {
    raw,
    unpacked,
    confirm() {
      if (read() !== raw) throw new SaveChangedError()
    },
    finish({ showReport = true } = {}) {
      if (commitMigration && !commitMigration(showReport)) throw new Error(NOT_MOVED)
      adoptEarlierSave(storage)
      // Reuse the same migrated ids when the diagram store first reads this save.
      if (readStartupText(storage, STORAGE_KEY) === raw) cacheSavedRead(raw, storage, unpacked)
    },
  }
}

/** Reverts completed recovery writes if any of the keys cannot be saved. */
type RecoveryResult = 'saved' | 'protected' | 'unavailable'

export function saveRecovery(saved: Saved, raw: string, storage: StorageLike): RecoveryResult {
  const written: { key: string; value: string; before: string | null }[] = []
  const recovery: StorageLike = {
    getItem: (key) => storage.getItem(key),
    removeItem: (key) => storage.removeItem(key),
    setItem: (key, value) => {
      const before = storage.getItem(key)
      storage.setItem(key, value)
      written.push({ key, value, before })
    },
  }

  const stash = stashUnreadable(raw, recovery)
  if (stash !== 'saved') return stash
  if (saveSaved(saved, recovery)) return 'saved'

  // Reversing the writes retraces the storage sizes that already fit.
  for (const { key, value, before } of written.reverse()) {
    try {
      if (storage.getItem(key) !== value) continue
      if (before === null) storage.removeItem(key)
      else storage.setItem(key, before)
    } catch {
      // Attempt to restore the other keys even if the browser refuses this write.
    }
  }
  throw new Error('Recovery could not safely save the diagrams.')
}

export function stashUnreadable(raw: string, storage: StorageLike = pageStorage()): RecoveryResult {
  try {
    const earlier = storage.getItem(UNREADABLE_KEY)
    if (earlier === raw) return 'saved'
    if (earlier !== null && blocksInText(earlier) > 0 && blocksInText(raw) === 0) return 'protected'
    storage.setItem(UNREADABLE_KEY, raw)
    return 'saved'
  } catch {
    return 'unavailable'
  }
}
