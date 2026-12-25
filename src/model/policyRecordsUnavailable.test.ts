import { expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { evidence, ledgerModel } from '../testing/policyRecords.ts'
import { parseModel } from './validate.ts'

vi.mock('./policyRecords.ts', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

it('opens a diagram, keeps its records and says so when the code that reads them does not load', async () => {
  const policyRecords = [evidence(), 'one that does not read']
  const read = await parseModel({ ...ledgerModel(), policyRecords }, [core])
  if (!read.ok) throw new Error(read.errors.join('; '))
  expect(read.model.policyRecords).toEqual(policyRecords)
  expect(read.warnings).toEqual(['The evidence and decisions about policy checks could not be checked, because a part of the app did not load. They are kept.'])
  expect(read.policyRecordWarnings).toEqual(read.warnings)
})
