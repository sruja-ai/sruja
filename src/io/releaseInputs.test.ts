import { Ajv2020 } from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import lockSchema from '../../docs/spec/extension-lock.schema.json'
import { packRegistry } from '../packs/appRegistry.ts'
import checkout from '../testing/corpus/releases/sruja-v0.2.0/docs/examples/checkout-retries.json?raw'
import { projectResolver } from './projectLinks.ts'
import { allItems, handoffProposal } from './proposedChange.ts'
import { readBlockLibraryFile } from '../panels/blockLibraryFile.ts'
import { parseBrowserInventory } from '../panels/compareResourcesFiles.ts'
import { parsePolicy } from '../rules/policyFormat.ts'
import { originOf, setOrigin, setTeamLinkRecord, teamLinkRecordOf } from '../state/teamLinks.ts'
import { differences } from '../testing/differences.ts'
import { storedDiagram } from './diagrams.ts'
import { bundleText, importDiagram } from './importExport.ts'
import { parseResourceInventory } from './resources/resourceInventory.ts'
import { parseResourceMapping } from './resources/resourceMapping.ts'
import { parseSaved, serializeSaved, type StorageLike } from './storage.ts'

const inputs = import.meta.glob<string>('../testing/corpus/releaseInputs/**/*.json', { eager: true, query: '?raw', import: 'default' })

it('redacts only the marked sample secret for browser comparison', () => {
  const production = inputs['../testing/corpus/releaseInputs/sruja-v0.11.0/docs/examples/team-archive/inventory-production.json']!
  const original = JSON.parse(production)
  const browser = parseBrowserInventory(JSON.parse(production))
  expect(original.resources[0].sensitive).toEqual(['adminToken'])
  delete original.resources[0].attributes.adminToken
  expect(browser).toEqual({ ok: true, value: original })
})

async function decode(name: string, text: string) {
  const value: unknown = JSON.parse(text)
  if (name.startsWith('library-')) {
    const result = await readBlockLibraryFile(new File([text], name))
    if (!result.ok) throw new Error(result.errors.join('; '))
    return result.library
  }
  if (name.startsWith('policy-') || name === 'finance-policy.json') {
    const result = parsePolicy(value)
    if (!result.ok) throw new Error(result.errors.join('; '))
    return result.policy
  }
  const result = name === 'mapping.json' ? parseResourceMapping(value) : parseResourceInventory(value)
  if (!result.ok) throw new Error(result.errors.join('; '))
  return result.value
}

const release12 = '../testing/corpus/releaseInputs/sruja-v0.12.0/'
const projectRoot = release12 + 'examples/project-links/'
const handoff = release12 + 'docs/examples/checkout-handoff.json'
const lock = release12 + 'docs/examples/team-archive.lock.json'

it('follows both released service links to the shared ledger', async () => {
  const project = projectResolver(async path => JSON.parse(inputs[projectRoot + path]!), packRegistry)
  const system = await project.open('system.json')
  const services = []
  for (const link of system.links) {
    const { target } = await project.follow(system, link)
    services.push(target.path)
    expect(target.links).toHaveLength(1)
    expect((await project.follow(target, target.links[0]!)).target.path).toBe('ledger.json')
  }
  expect(services.sort()).toEqual(['services/orders.json', 'services/payments.json'])
})

it('applies the released handoff to its original checkout revision', async () => {
  const base = await importDiagram(checkout)
  if (!base.ok) throw new Error(base.errors.join('; '))
  const plan = await handoffProposal(base.model, JSON.parse(inputs[handoff]!))
  const next = plan.build(allItems(plan))
  expect(next.edges.map(edge => [edge.id, edge.props.retries])).toEqual([['e1', 1], ['e2', 1]])
})

it('accepts the released extension lock', () => {
  const validate = new Ajv2020().compile(lockSchema)
  expect(validate(JSON.parse(inputs[lock]!)), JSON.stringify(validate.errors)).toBe(true)
})

describe('released team inputs', () => {
  const standalone = Object.entries(inputs).filter(([path]) => path !== lock && path !== handoff && !path.startsWith(projectRoot))
  it.each(standalone)('%s keeps every field through both reads', async (path, text) => {
    const name = path.split('/').at(-1)!
    const first = await decode(name, text)
    expect(first).toEqual(JSON.parse(text))
    expect(await decode(name, JSON.stringify(first))).toEqual(JSON.parse(text))
  })
})

const at = '2026-12-01T10:00:00Z'
const model = {
  version: 1,
  nodes: [{ id: 'orders', type: 'service', name: 'Orders', props: {}, layer: 'app' }],
  edges: [], layout: { orders: { x: 12, y: 20, w: 160, h: 64 } }, packs: [{ id: 'core', version: '1.0.0' }],
  layers: [{ id: 'app', name: 'Application', order: 0, orientation: 'row' }],
  comments: [{ id: 'note', target: 'orders', author: 'Reviewer', at, text: 'Who owns retries?' }],
  decisions: [{ id: 'choice', target: 'orders', statement: 'Retry once', status: 'accepted' }],
  externalLinks: [{ url: 'https://tracker.example.test/1?team=A#why', label: 'Retries' }],
  dismissed: ['core-no-timeout:e1'],
}

it('preserves review context on a private diagram and detects an invented companion diagram', async () => {
  const first = await importDiagram(JSON.stringify(model))
  if (!first.ok) throw new Error(first.errors.join('; '))
  expect(differences(model, first)).toEqual([])
  const main = storedDiagram(first.model, null, { id: 'main', name: 'Orders' }, 0)
  const reopened = await importDiagram(bundleText([main]))
  if (!reopened.ok) throw new Error(reopened.errors.join('; '))
  expect(differences(model, reopened)).toEqual([])
  const extra = { ...main, id: 'extra', name: 'Extra' }
  first.others.push(extra)
  const invented = await importDiagram(bundleText([main, extra]))
  if (!invented.ok) throw new Error(invented.errors.join('; '))
  for (const result of [first, invented]) {
    expect(differences(model, result)).toEqual([{ kind: 'added', path: 'diagrams[extra]', detail: expect.any(String) }])
  }
})

it('keeps the system, parent, version and diagram order of a linked file across two saves', async () => {
  const root = { ...model, nodes: [{ ...model.nodes[0], opens: 'child' }] }
  const system = { id: 'system', name: 'Shop', rootDiagramId: 'main', createdAt: at, updatedAt: at, lastOpenedDiagramId: 'child' }
  const original = {
    version: 2,
    systems: [system],
    diagrams: [
      { id: 'main', name: 'Shop', systemId: system.id, parent: null, model: root },
      { id: 'child', name: 'Orders', systemId: system.id, parent: { diagramId: 'main', blockId: 'orders' }, model },
    ],
  }
  let text = JSON.stringify(original)
  for (let i = 0; i < 2; i++) {
    const read = await importDiagram(text)
    if (!read.ok) throw new Error(read.errors.join('; '))
    expect(read.warnings).toEqual([])
    expect(read.leftOut).toEqual([])
    const diagrams = [read, ...read.others].map(one => storedDiagram(one.model, null, one, 0))
    text = bundleText(diagrams, read.systems)
    expect(JSON.parse(text)).toEqual(original)
  }
})

it('migrates a version 2 browser save with its nested diagram and keeps its view on restart', () => {
  const root = { ...model, nodes: [{ ...model.nodes[0], opens: 'child' }] }
  const diagrams = [root, model].map((drawing, i) => ({
    id: i ? 'child' : 'root', name: i ? 'Details' : 'System', model: drawing,
    viewport: { x: 12, y: 6, zoom: 0.8 }, savedAt: 42,
  }))
  const migrated = parseSaved(JSON.stringify({ version: 2, open: 'child', prefs: { theme: 'dark' }, diagrams })).saved
  if (!migrated) throw new Error('missing migrated save')
  expect(migrated).toMatchObject({ version: 3, open: 'child', prefs: { theme: 'dark' }, diagrams })
  expect(migrated.diagrams[1]?.parent).toEqual({ diagramId: 'root', blockId: 'orders' })
  expect(parseSaved(serializeSaved(migrated)).saved).toEqual(migrated)
})

it('keeps the exact published version and the older copy a reader opened separately', () => {
  const entries = new Map<string, string>()
  const storage: StorageLike = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  }
  const share = 'abcdefghijklmnop'
  const record = {
    version: 4, note: 'Updated', summary: 'Added Orders', publishedAt: at, title: 'Checkout', days: 90 as const,
    diagramJson: JSON.stringify({ version: 1, nodes: model.nodes, edges: [] }), publisherUid: 'example',
  }
  setOrigin('copy', { share, version: 2 }, storage)
  setTeamLinkRecord(share, record, storage)
  expect(originOf('copy', storage)).toEqual({ share, version: 2 })
  expect(teamLinkRecordOf(share, storage)).toEqual(record)
})
