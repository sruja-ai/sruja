import { expect, it } from 'vitest'
import { blockLibraryOf, parseBlockLibrary } from '../model/blockLibrary.ts'
import { applyBlockLibrary, planBlockLibrary } from '../model/blockLibraryPlan.ts'
import { shapeOf } from '../model/blockShapes.ts'
import { defaultProps } from '../model/defaults.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import { GENERAL_KIND } from '../packs/generalKind.ts'
import { sectionsOfNode } from '../packs/properties.ts'
import { createRegistry, packsFor } from '../packs/registry.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { typeIdOf } from '../panels/customBlocks.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { edge, model, node, savedWith, stored } from '../testing/fixtures.ts'
import { bundleText } from './importExport.ts'
import { coverageOf, parsePolicy } from './policy.ts'
import { parseSaved, serializeSaved } from './storage.ts'

const contract: PaletteEntry = {
  type: 'contract', label: 'Contract', extends: 'core.general', colour: '#64748B', category: 'Custom blocks',
  props: [{ key: 'term', label: 'Term', type: 'text' }],
}
const agreement = { ...node('agreement', 'contract', { term: 'Annual' }), about: { owner: 'Platform' }, notes: 'Reviewed annually.' }
const rules = ['contract', 'core.general', 'node'].map((scope) => ({
  id: `confirm-term-${scope}`, severity: 'warn', appliesTo: [scope],
  when: { prop: 'term', eq: 'Annual' }, question: 'Who confirms this term?', why: 'The term changes at renewal.',
}))
const readPolicy = () => parsePolicy({
  schemaVersion: 1, id: 'our-terms', name: 'Our terms', version: '1.0.0',
  maintainer: 'Platform', description: 'Contract terms.', rules,
})
const drawing = {
  ...model([agreement, node('other', 'core.general')], [edge('agreement', 'other')]),
  blocks: [contract], blockShapes: { contract: 'document' },
}
const registry = createRegistry([])

it('round-trips a shaped type, its own property, owner and notes through saving and file export', async () => {
  const saved = savedWith([stored('contracts', 'Contracts', [], { model: drawing })])
  const reopened = parseSaved(serializeSaved(saved)).saved?.diagrams[0]
  expect(reopened).toBeDefined()
  const read = await parseModel(JSON.parse(bundleText([reopened!])), [core])
  expect(read).toMatchObject({ ok: true, warnings: [], model: { nodes: drawing.nodes, blocks: [contract] } })
  if (!read.ok) throw new Error(read.errors.join('\n'))
  expect(shapeOf(read.model, 'contract')).toBe('document')
  expect(isKindOf(packsFor(read.model, registry), 'contract', 'core.general')).toBe(true)
})

it('exports and adds a library whose type extends General', async () => {
  const exported = await blockLibraryOf(drawing, { id: 'our.blocks', name: 'Our blocks', version: '1.0.0' })
  expect(exported.ok).toBe(true)
  if (!exported.ok) throw new Error(exported.errors.join('\n'))
  const read = await parseBlockLibrary(JSON.parse(JSON.stringify(exported.library)))
  if (!read.ok) throw new Error(read.errors.join('\n'))
  const blank = model()
  const added = applyBlockLibrary(blank, planBlockLibrary(blank, read.library, [core]))
  expect(added.blocks).toEqual([contract])
  expect(shapeOf(added, 'contract')).toBe('document')
})

it('raises policies by type, base, and node in the browser store and policy coverage', async () => {
  const read = readPolicy()
  if (!read.ok) throw new Error(read.errors.join('\n'))
  const withPolicy = { ...drawing, policies: [read.policy] }
  useDiagram.setState(createInitialState(registry), true)
  await useDiagram.getState().open(withPolicy)
  const { findings, packs } = useDiagram.getState()
  expect(coverageOf(withPolicy, packs, read.policy).checks.map((check) => check.status)).toEqual(['raised', 'raised', 'raised'])
  expect(findings.map(({ ruleId, targetId }) => [ruleId, targetId])).toEqual([
    ['core-no-timeout', 'agreement->other'],
    ['our-terms/confirm-term-contract', 'agreement'],
    ['our-terms/confirm-term-core.general', 'agreement'],
    ['our-terms/confirm-term-node', 'agreement'],
  ])
})

// Before there was a General kind, naming a type "General" in the editor gave it the id "general".
const teamsGeneral: PaletteEntry = { type: 'general', label: 'General', extends: 'service', colour: '#4F6BED', category: 'Custom blocks' }

it('keeps a type a team had already named General apart from the General kind', async () => {
  const both = { ...model([node('old', 'general'), node('terms', 'contract')]), blocks: [teamsGeneral, contract] }
  const read = await parseModel(JSON.parse(JSON.stringify(both)), [core])
  if (!read.ok) throw new Error(read.errors.join('\n'))
  const packs = packsFor(read.model, registry)
  expect(isKindOf(packs, 'general', 'service')).toBe(true)
  expect(isKindOf(packs, 'general', GENERAL_KIND)).toBe(false)
  expect(isKindOf(packs, 'contract', GENERAL_KIND)).toBe(true)
  expect(isKindOf(packs, 'contract', 'service')).toBe(false)
  expect(defaultProps(packs, 'contract')).toEqual({})
  expect(sectionsOfNode(packs, 'contract').flatMap((section) => section.fields.map((field) => field.key))).toEqual(['term'])

  const exported = await blockLibraryOf(read.model, { id: 'our.blocks', name: 'Our blocks', version: '1.0.0' })
  if (!exported.ok) throw new Error(exported.errors.join('\n'))
  expect((await parseBlockLibrary(JSON.parse(JSON.stringify(exported.library)))).ok).toBe(true)
})

it('has an id that neither the type editor nor a block library can give a type', async () => {
  for (const name of ['General', 'Core general', GENERAL_KIND]) expect(typeIdOf(name)).not.toBe(GENERAL_KIND)
  const library = { schemaVersion: 1, id: 'our.blocks', name: 'Our blocks', version: '1.0.0', blocks: [{ ...teamsGeneral, type: GENERAL_KIND }] }
  const read = await parseBlockLibrary(library)
  expect(read.ok ? [] : read.errors.join('\n')).toContain('pattern')
})
