import { expect, it } from 'vitest'
import { MIGRATED_FLAG, dismissMigrationReport, pendingMigrationReport } from './storage.ts'
import type { MigrationReport } from './migrate.ts'
import type { StorageLike } from './storage.ts'

/*
 * The report a migration leaves to be shown once (the systems change, phase 5B): the flag names the
 * moment it happened and carries the report; Done takes the flag away and the backup that belongs to
 * that very moment, leaving every other backup to its own thirty days.
 */

const store = (): StorageLike => {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
    keys: () => [...entries.keys()],
  }
}

const theReport: MigrationReport = {
  systems: [{ id: 'a', name: 'A', diagramCount: 3 }],
  standalone: [{ id: 'b', name: 'B' }],
  dropped: [{ from: 'x', fromName: 'X', block: 'blk', to: 'y', toName: 'Y', reason: 'self-link' }],
}

it('reads the report the migration left to be shown', () => {
  const backing = store()
  backing.setItem(MIGRATED_FLAG, JSON.stringify({ at: 1234, report: theReport }))
  expect(pendingMigrationReport(backing)).toEqual({ at: 1234, report: theReport })
})

it('asks for nothing when the flag is missing or is not a report', () => {
  const backing = store()
  expect(pendingMigrationReport(backing)).toBeNull()
  backing.setItem(MIGRATED_FLAG, '{not json')
  expect(pendingMigrationReport(backing)).toBeNull()
  backing.setItem(MIGRATED_FLAG, JSON.stringify({ at: 1, noReport: true }))
  expect(pendingMigrationReport(backing)).toBeNull()
})

it('on Done, takes the flag and the backup of that very moment, and only that', () => {
  const backing = store()
  backing.setItem(MIGRATED_FLAG, JSON.stringify({ at: 1234, report: theReport }))
  backing.setItem('sruja.backup.2.1234', 'the save the migration replaced')
  backing.setItem('sruja.backup.2.9999', 'an unrelated backup')

  dismissMigrationReport(backing)

  expect(backing.getItem(MIGRATED_FLAG)).toBeNull()
  expect(backing.getItem('sruja.backup.2.1234')).toBeNull()
  expect(backing.getItem('sruja.backup.2.9999')).toBe('an unrelated backup')
})

it('on the next visit, backups past their thirty days are let go', async () => {
  const { restore } = await import('./startup.ts')
  const backing = store()
  const stale = Date.now() - 31 * 24 * 60 * 60 * 1000
  const fresh = Date.now()
  backing.setItem('sruja.backup.2.' + stale, 'a backup well past its month')
  backing.setItem('sruja.backup.2.' + fresh, 'a fresh backup')

  await restore(backing)

  expect(backing.getItem('sruja.backup.2.' + stale)).toBeNull()
  expect(backing.getItem('sruja.backup.2.' + fresh)).toBe('a fresh backup')
})
