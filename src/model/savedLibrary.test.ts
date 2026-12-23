import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { model as diagram } from '../testing/fixtures.ts'
import { applyBlockLibrary, planBlockLibrary } from './blockLibraryPlan.ts'
import { suggestedLibraryDetails, versionTakenProblem } from './savedLibrary.ts'
import type { Model } from './types.ts'

const type = (id: string, label = id): PaletteEntry => ({ type: id, label, colour: '#4F6BED', category: 'Acme', extends: 'service' })
const add = (model: Model, version: string, ...blocks: PaletteEntry[]) =>
  applyBlockLibrary(model, planBlockLibrary(model, { schemaVersion: 1, id: 'acme', name: 'Acme', version, blocks }, [core]))
const details = (version: string) => ({ id: 'acme', name: 'Acme', version })

const first = add(diagram([]), '1.0.0', type('payments'), type('ledger'))

it('offers the version the types came from when they are all unchanged', () => {
  expect(suggestedLibraryDetails(first)).toEqual(details('1.0.0'))
  expect(versionTakenProblem(first, details('1.0.0'))).toBeNull()
})

it.each<[string, Model]>([
  ['come from two versions', add(first, '2.0.0', type('ledger', 'Ledger'))],
  ['were changed here', { ...first, blocks: [type('payments', 'Pay'), type('ledger')] }],
  ['include one of the diagram’s own', { ...first, blocks: [...first.blocks!, type('risk')] }],
])('asks for a new version when the types %s', (_, model) => {
  expect(suggestedLibraryDetails(model)).toEqual(details(''))
  expect(versionTakenProblem(model, details('1.0.0'))).toContain('Give it a new version')
  expect(versionTakenProblem(model, details('3.0.0'))).toBeNull()
})

it('offers nothing for types that did not come from one library', () => {
  expect(suggestedLibraryDetails({ ...diagram([]), blocks: [type('risk')] })).toBeUndefined()
})
