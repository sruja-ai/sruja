import { beforeEach, expect, it, vi } from 'vitest'
import { trackVersions } from '../io/localVersions.ts'
import { node, savedWith, stored } from '../testing/fixtures.ts'
import { noteAuthored, noteLoaded, resetForTests } from './staleTab.ts'

vi.mock('../io/localVersions.ts', () => ({ trackVersions: vi.fn() }))

const before = savedWith([stored('d1', 'Orders', [node('svc1', 'service')])])
const beforeText = JSON.stringify(before)

beforeEach(() => {
  resetForTests()
  vi.mocked(trackVersions).mockReset()
  noteLoaded(before)
})

// The version store is an IndexedDB module loaded on first use. A save that moved only `open` or a
// timestamp has nothing to record, and must not cost a cold editor its download.
it('does not load the version store for a save that changed no diagram', async () => {
  const same = structuredClone(before)
  noteAuthored(same, beforeText, beforeText)
  await vi.dynamicImportSettled()
  expect(trackVersions).not.toHaveBeenCalled()
})

it('loads the version store when a save changed a diagram', async () => {
  const edited = savedWith([stored('d1', 'Orders', [node('svc1', 'service'), node('svc2', 'service')])])
  noteAuthored(edited, JSON.stringify(edited), beforeText)
  await vi.dynamicImportSettled()
  expect(trackVersions).toHaveBeenCalledTimes(1)
  expect(trackVersions).toHaveBeenCalledWith(expect.anything(), edited)
})

it('loads the version store when the set of diagrams changed', async () => {
  const added = savedWith([stored('d1', 'Orders', [node('svc1', 'service')]), stored('d2', 'Billing', [node('pay', 'service')])])
  noteAuthored(added, JSON.stringify(added), beforeText)
  await vi.dynamicImportSettled()
  expect(trackVersions).toHaveBeenCalledTimes(1)
})
