import { beforeEach, expect, it, vi } from 'vitest'
import { missedAutomaticVersion, clearVersionMissed } from '../io/versionMissed.ts'
import { node, savedWith, stored } from '../testing/fixtures.ts'
import { noteAuthored, noteLoaded, resetForTests } from './staleTab.ts'

// The version store is a lazy chunk. After a deployment its old address no longer exists, so the
// import rejects instead of loading.
vi.mock('../io/localVersions.ts', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})

const before = savedWith([stored('d1', 'Orders', [node('svc1', 'service')])])
const beforeText = JSON.stringify(before)

beforeEach(() => {
  resetForTests()
  clearVersionMissed('d1')
  noteLoaded(before)
})

it('marks the automatic version as missed when the version store cannot load', async () => {
  const edited = savedWith([stored('d1', 'Orders', [node('svc1', 'service'), node('svc2', 'service')])])
  noteAuthored(edited, JSON.stringify(edited), beforeText)
  await vi.dynamicImportSettled()
  expect(missedAutomaticVersion('d1')).toBe(true)
})

it('marks nothing when the save changed no diagram', async () => {
  noteAuthored(structuredClone(before), beforeText, beforeText)
  await vi.dynamicImportSettled()
  expect(missedAutomaticVersion('d1')).toBe(false)
})
