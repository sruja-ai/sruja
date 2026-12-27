import { describe, expect, it, vi } from 'vitest'
import { createRegistry } from '../packs/registry.ts'
import type { PackManifest } from '../packs/types.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node, systemRecord } from '../testing/fixtures.ts'
import { ordersBundle } from './example.ts'
import { bundleText, diagramFilename, downloadDiagram, importDiagram } from './importExport.ts'
import { DEFAULT_VIEWPORT } from './storage.ts'
import type { StoredDiagram } from './storage.ts'

const privacy: PackManifest = {
  id: 'privacy',
  name: 'Privacy',
  version: '1.0.0',
  description: '',
  propertyExtensions: [{ targets: ['node'], props: [{ key: 'sealed', label: 'Sealed', type: 'boolean', default: false }] }],
}
const installed = (...packs: PackManifest[]) => createRegistry(packs.map((pack) => ({ folder: pack.id, load: () => Promise.resolve(pack) })))
const coreOnly = installed()

describe('importDiagram', () => {
  it('accepts the text of a diagram file', async () => {
    const text = JSON.stringify({ version: 1, nodes: [node('svc1', 'service')], edges: [] })

    const result = await importDiagram(text, coreOnly)

    expect(result.ok && result.model.nodes.map((n) => n.id)).toEqual(['svc1'])
    expect(result).not.toHaveProperty('errors')
  })

  it('says plainly when the file is not JSON at all', async () => {
    expect(await importDiagram('this is not json', coreOnly)).toEqual({ ok: false, errors: ['This file is not valid JSON.'] })
    expect(await importDiagram('', coreOnly)).toEqual({ ok: false, errors: ['This file is empty.'] })
  })

  it('passes on what is wrong with a diagram that does not hold together', async () => {
    const result = await importDiagram(JSON.stringify({ version: 1 }), coreOnly)

    expect(result).toEqual({ ok: false, errors: ['the diagram: is missing "nodes"', 'the diagram: is missing "edges"'] })
  })

  it('checks a diagram against the packs its file lists', async () => {
    const text = JSON.stringify({ version: 1, nodes: [node('db1', 'database', { sealed: 'yes' })], edges: [], packs: [{ id: 'privacy', version: '1.0.0' }] })

    expect(await importDiagram(text, installed(privacy))).toEqual({ ok: false, errors: ['nodes[0].props.sealed: must be boolean'] })
  })

  it('keeps the list of packs, and says which of them cannot be used here', async () => {
    const packs = [{ id: 'privacy', version: '1.0.0' }, { id: 'away' }]
    const text = JSON.stringify({ version: 1, nodes: [node('db1', 'database')], edges: [], packs })
    const result = await importDiagram(text, installed(privacy))

    expect(result.ok && result.model.packs).toEqual([{ id: 'core', version: '1.0.0' }, ...packs])
    expect(result.ok && result.leftOut).toEqual([
      { id: 'away', reason: 'is not installed in this copy of the app. Its blocks are shown as generic blocks and its questions are not asked.' },
    ])
  })

  it('takes a file that lists core, as the file format does, with nothing left out and nothing extra to load', async () => {
    let loads = 0
    const registry = createRegistry([{ folder: 'privacy', load: () => (loads++, Promise.resolve(privacy)) }])
    const text = JSON.stringify({ version: 1, nodes: [node('db1', 'database')], edges: [], packs: [{ id: 'core', version: '0.1.0' }] })

    const result = await importDiagram(text, registry)

    expect(result).toEqual({ ok: true, id: '', name: '', leftOut: [], warnings: [], model: expect.any(Object), others: [] })
    expect(result.ok && result.model.packs).toEqual([{ id: 'core', version: '0.1.0' }])
    expect(loads).toBe(0)
  })

  it('opens a file that names a block or a group it does not have, and says what was left out', async () => {
    const text = JSON.stringify({
      version: 1,
      nodes: [{ ...node('svc1', 'service'), parent: 'nowhere' }, node('db1', 'database')],
      edges: [{ id: 'svc1->db9', from: 'svc1', to: 'db9', props: {} }],
    })

    const result = await importDiagram(text, coreOnly)

    expect(result.ok && result.warnings).toEqual([
      'nodes[0]: "parent" names "nowhere", which is not in the diagram, so the block is left at the top level',
      'edges[0]: connects to "db9", which is not a block, so the connection is left out',
    ])
    expect(result.ok && result.model.edges).toEqual([])
    expect(result.ok && result.model.nodes[0]?.parent).toBeUndefined()
  })

  it('refuses a list of packs that is not a list, like any other mistake', async () => {
    const text = JSON.stringify({ version: 1, nodes: [], edges: [], packs: 'privacy' })

    expect(await importDiagram(text, installed(privacy))).toEqual({ ok: false, errors: ['packs: must be array'] })
  })
})

describe('a file that holds several diagrams', () => {
  const lake = { id: 'd1', name: 'Lake', model: { version: 1, nodes: [{ ...node('svc1', 'service'), opens: 'd2' }], edges: [], layout: {} } }
  const detail = { id: 'd2', name: 'Ingestion detail', model: { version: 1, nodes: [node('db1', 'database')], edges: [], layout: {} } }
  const saved = (diagrams: unknown[]) => JSON.stringify({ diagrams })

  it('is read as the diagram the file is about, with the ones its blocks open saved beside it', async () => {
    const result = await importDiagram(saved([lake, detail]), coreOnly)

    expect(result.ok && result.model.nodes[0]?.opens).toBe('d2')
    expect(result.ok && result.id).toBe('d1')
    expect(result.ok && result.name).toBe('Lake')
    expect(result.ok && result.others).toEqual([{ id: 'd2', name: 'Ingestion detail', model: expect.any(Object) }])
    expect(result.ok && result.others[0]?.model.nodes[0]?.id).toBe('db1')
  })

  it('is refused whole when one of the diagrams does not hold together, and says which one', async () => {
    const broken = { id: 'd2', name: 'Ingestion detail', model: { version: 1, nodes: [node('db1', 'database')] } }

    expect(await importDiagram(saved([lake, broken]), coreOnly)).toEqual({ ok: false, errors: ['Ingestion detail: the diagram: is missing "edges"'] })

    const newer = { id: 'd2', name: 'Ingestion detail', model: { version: 2, nodes: [node('db1', 'database')], edges: [] } }
    const refused = await importDiagram(saved([lake, newer]), coreOnly)
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(refused.errors[0]).toContain('Ingestion detail: version: unsupported diagram version 2 (supported: 1).')
      expect(refused.errors[0]).toContain('Keep the original file unchanged.')
    }
  })

  it('is refused when an entry has no diagram in it, or no name', async () => {
    expect(await importDiagram(saved([lake, { id: 'd2', name: 'No model' }]), coreOnly)).toEqual({
      ok: false,
      errors: ['diagrams[1]: has no diagram in it, so nothing was opened'],
    })
    expect(await importDiagram(saved([lake, { id: 'd2', model: detail.model }]), coreOnly)).toEqual({ ok: false, errors: ['diagrams[1]: needs an id and a name of its own, so nothing was opened'] })
    expect(await importDiagram(JSON.stringify({ diagrams: 'nope' }), coreOnly)).toEqual({ ok: false, errors: ['diagrams: must be array'] })
    expect(await importDiagram(saved([]), coreOnly)).toEqual({ ok: false, errors: ['This file holds no diagram.'] })
    // Two with the same id could not be told apart by the blocks that open them.
    expect(await importDiagram(saved([lake, detail, { ...detail, name: 'Twice' }]), coreOnly)).toEqual({ ok: false, errors: ['diagrams[2]: repeats the id "d2"'] })
  })

  it('says what was left out of any of the diagrams, naming the one beside the main one', async () => {
    const ghost = { id: 'd2', name: 'Ingestion detail', model: { version: 1, nodes: [node('db1', 'database')], edges: [{ id: 'e9', from: 'db1', to: 'ghost', props: {} }] } }
    const main = { ...lake, model: { ...lake.model, edges: [{ id: 'e1', from: 'svc1', to: 'ghost', props: {} }] } }

    const result = await importDiagram(saved([main, ghost]), coreOnly)

    expect(result.ok && result.warnings).toEqual(['edges[0]: connects to "ghost", which is not a block, so the connection is left out', 'Ingestion detail: edges[0]: connects to "ghost", which is not a block, so the connection is left out'])
  })

  it('validates cross-diagram flow steps across the diagrams in a bundle and warns when a diagram is missing', async () => {
    const main = {
      ...lake,
      model: {
        ...lake.model,
        flows: [
          {
            id: 'f1',
            name: 'Across',
            steps: [
              { id: 's1', type: 'process', caption: 'Into detail.', nodes: ['svc1'], into: true },
              { id: 's2', type: 'note', caption: 'In detail.', diagram: 'd2', nodes: ['db1'] },
              { id: 's3', type: 'note', caption: 'Gone.', diagram: 'missing', nodes: ['db1'], into: true },
              { id: 's4', type: 'note', caption: 'Back.', out: true },
            ],
          },
        ],
      },
    }

    const result = await importDiagram(saved([main, detail]), coreOnly)

    expect(result.ok && result.model.flows?.[0]?.steps).toEqual([
      { id: 's1', type: 'process', caption: 'Into detail.', nodes: ['svc1'], into: true },
      { id: 's2', type: 'note', caption: 'In detail.', diagram: 'd2', nodes: ['db1'] },
      { id: 's3', type: 'note', caption: 'Gone.' },
      { id: 's4', type: 'note', caption: 'Back.', out: true },
    ])
    expect(result.ok && result.warnings).toEqual([
      'flows[0].steps[2]: belongs to "missing", which is not a diagram in the file, so its marks are left out',
    ])
  })
})

describe('diagramFilename', () => {
  it('writes one diagram on its own, as it always was, and several together with their systems and their places in them', () => {
    const one: StoredDiagram[] = [{ id: 'd1', name: 'Orders', model: { version: 1, nodes: [node('svc1', 'service')], edges: [], layout: {}, dismissed: [], packs: [] }, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: '', parent: null }]
    expect(bundleText(one)).toBe(`${JSON.stringify(one[0]!.model, null, 2)}\n`)

    const sys = systemRecord('s1', 'Orders system', 'd1')
    const two = [...one, { ...one[0]!, id: 'd2', name: 'Orders detail', systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' } }]
    const written = JSON.parse(bundleText(two, [sys]))
    expect(written).toEqual({
      version: 2,
      systems: [sys],
      diagrams: two.map(({ id, name, systemId, parent, model }) => ({ id, name, systemId, parent, model })),
    })
    // Where each view was left is this browser's business, and is not written.
    expect(bundleText(two, [sys])).not.toContain('viewport')
  })

  it('round-trips a system through the file: the system and the places survive as they were written', async () => {
    const sys = systemRecord('s1', 'Orders system', 'd1')
    const top: StoredDiagram = { id: 'd1', name: 'Orders', model: { version: 1, nodes: [node('svc1', 'service')], edges: [], layout: {}, dismissed: [], packs: [] }, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: 's1', parent: null }
    const inside: StoredDiagram = { id: 'd2', name: 'Orders detail', model: { version: 1, nodes: [node('db1', 'database')], edges: [], layout: {}, dismissed: [], packs: [] }, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 2, systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' } }

    const result = await importDiagram(bundleText([top, inside], [sys]))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.systems).toEqual([sys])
    expect(result.model.nodes.map((one) => one.id)).toEqual(['svc1'])
    const insideEntry = result.others[0]!
    expect(insideEntry.name).toBe('Orders detail')
    expect(insideEntry.systemId).toBe('s1')
    expect(insideEntry.parent).toEqual({ diagramId: 'd1', blockId: 'svc1' })
  })

  it('reads a file that holds a whole system without knowing one: each diagram opens another, and the tree is read from that', async () => {
    const legacy = JSON.stringify({
      diagrams: [
        { id: 'd1', name: 'Lake', model: model([{ ...node('svc1', 'service'), opens: 'd2' }]) },
        { id: 'd2', name: 'Detail', model: model([node('db1', 'database')]) },
      ],
    })

    const result = await importDiagram(legacy)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.systems ?? []).toEqual([])
    expect(result.model.nodes[0]?.opens).toBe(result.others[0]!.id)
  })

  it('names a download after the diagram', () => {
    expect(diagramFilename('Orders system')).toBe('orders-system.json')
    expect(diagramFilename('  Data lake: v2 (draft) ')).toBe('data-lake-v2-draft.json')
  })

  it('falls back to the moment it was made when the diagram has no usable name', () => {
    expect(diagramFilename(undefined, new Date(2026, 11, 4, 9, 5))).toBe('diagram-2026-12-04-0905.json')
    expect(diagramFilename('***', new Date(2026, 11, 4, 9, 5))).toBe('diagram-2026-12-04-0905.json')
  })
})

// A file the app itself writes opens again — the round trip of the diagramming review (P2.3): the
// example of the first visit, downloaded as a file, is one this app can open, with everything it
// carried coming back.
describe('a file the app itself writes opens again', () => {
  const kept = (id: string, name: string, model: StoredDiagram['model'], parent: StoredDiagram['parent'], savedAt: number): StoredDiagram => ({
    id,
    name,
    model,
    viewport: DEFAULT_VIEWPORT,
    savedAt,
    systemId: '',
    parent,
  })

  it('is the example of the first visit, whole, with the diagrams its blocks open', async () => {
    const bundle = ordersBundle([core])
    const text = bundleText([
      kept(bundle.id, bundle.name, bundle.model, null, 1),
      ...bundle.others.map((other, at) => kept(other.id, other.name, other.model, { diagramId: bundle.id, blockId: 'svc2' }, 2 + at)),
    ])

    const result = await importDiagram(text, coreOnly)
    expect(result.ok, result.ok ? '' : result.errors.join('; ')).toBe(true)
    if (!result.ok) return
    // Everything came back: the main diagram's blocks and connections, and the diagram beside it.
    expect(result.model.nodes.length).toBe(bundle.model.nodes.length)
    expect(result.others.length).toBe(bundle.others.length)
  })
})

it('keeps emergency downloads available when the app cannot show a dialog', async () => {
  const link = { download: '', click: vi.fn(), remove: vi.fn() }
  vi.stubGlobal('document', { createElement: () => link, body: { append: vi.fn() } })
  const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
  try {
    const diagram = model([node('orders', 'service', { description: 'x'.repeat(5242880) })])
    downloadDiagram(diagram, 'Orders')
    expect(link.download).toBe('orders-recovery.json')
    expect(link.click).toHaveBeenCalledOnce()
    const blob = url.mock.calls[0]![0]
    expect(blob instanceof Blob && await blob.text()).toBe(JSON.stringify(diagram, null, 2) + '\n')
  } finally {
    vi.unstubAllGlobals()
    url.mockRestore()
  }
})
