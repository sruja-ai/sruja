import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, node } from '../testing/fixtures.ts'
import { parseModel } from './validate.ts'

const diagram = () => ({
  version: 1,
  nodes: [node('svc1', 'service'), node('db1', 'database')],
  edges: [edge('svc1', 'db1')],
  layout: { svc1: { x: 0, y: 0, w: 200, h: 64 }, db1: { x: 320, y: 140, w: 160, h: 80 } },
  dismissed: ['core-no-timeout:svc1->db1'],
})

const minimal = () => ({ version: 1, nodes: [{ id: 'a', type: 'service', name: 'A' }], edges: [] })

const CORE = { id: 'core', version: '1.0.0' }

describe('the blocks a file defines', () => {
  const block = { type: 'paymentService', label: 'Payment service', icon: 'service', colour: '#4F6BED', category: 'Payments', extends: 'service', defaults: {}, props: [{ key: 'fallsBack', label: 'Falls back', type: 'boolean' }] }

  it('keeps the blocks a file defines, so the drawing is its pack', async () => {
    const defined = { ...diagram(), blocks: [block] }

    expect(await parseModel(defined, [core])).toEqual({ ok: true, model: { ...defined, packs: [CORE] }, warnings: [] })
  })

  it('leaves the blocks out of a file that defines none', async () => {
    const result = await parseModel(diagram(), [core])

    expect(result.ok && 'blocks' in result.model).toBe(false)
  })

  it('leaves out a block that is not well formed, and says which', async () => {
    const broken = { ...diagram(), blocks: [{ type: 'noLabel' }] }
    const result = await parseModel(broken, [core])

    expect(result.ok && result.model.blocks).toEqual([])
    expect(result.ok && result.warnings.join(' ')).toContain('blocks[0]')
  })

  const defining = (count: number, inUse: string[] = []) => ({
    ...diagram(),
    nodes: [...diagram().nodes, ...inUse.map((type, at) => ({ id: `own${at}`, type, name: `Own ${at}` }))],
    blocks: Array.from({ length: count }, (_, at) => ({ ...block, type: `block${at + 1}`, label: `Block ${at + 1}` })),
  })

  it('opens twenty types, those in use among them, and refuses more with which are over', async () => {
    const full = await parseModel(defining(20, ['block20']), [core])
    expect(full.ok && full.model.blocks).toHaveLength(20)
    expect(full.ok && full.warnings).toEqual([])

    const one = await parseModel(defining(21, ['block21']), [core])
    expect(one).toEqual({ ok: false, errors: [expect.stringMatching(/^blocks: 21 custom block types, and 20 at most\.\nKeep this file\. In a copy, .* remove one type, and open the copy\.\nOver the limit: Block 21 \(block21\), used by 1 block\.$/)] })

    const many = await parseModel(defining(27, ['block22', 'block22']), [core])
    const said = many.ok ? '' : many.errors.join()
    expect(said).toContain('Block 21 (block21), not used; Block 22 (block22), used by 2 blocks')
    for (const at of [21, 23, 24, 25, 26, 27]) expect(said).toContain(`Block ${at} (block${at}), not used`)
  })

  it('names the last of many types over the limit, with how many blocks use it', async () => {
    const many = await parseModel(defining(27, ['block27']), [core])
    expect(many.ok ? '' : many.errors.join()).toContain('Block 27 (block27), used by 1 block.')
  })

  it('says which entries are not block types in the refusal too, without counting them', async () => {
    const entries = { ...defining(27, ['block27']), blocks: [...defining(27).blocks, { type: 'noLabel' }] }
    const refused = await parseModel(entries, [core])
    const said = refused.ok ? '' : refused.errors.join('\n')
    expect(said).toContain('27 custom block types')
    expect(said).toContain('blocks[27]: "noLabel" is not shaped like a block type')

    const kept = await parseModel(entries, [core], { keepExtraBlockTypes: true })
    expect(kept.ok && kept.model.blocks).toHaveLength(27)
    expect(kept.ok && kept.warnings).toEqual(['blocks[27]: "noLabel" is not shaped like a block type, so it is left out'])
  })

  it('says a file has too many types before its other problems, since a message shows only the first few', async () => {
    const broken = { ...defining(21), nodes: Array.from({ length: 6 }, () => ({ id: 'same', type: 'service', name: 'Same' })) }
    const refused = await parseModel(broken, [core])
    expect(refused.ok ? [] : refused.errors.length).toBeGreaterThan(1)
    expect(refused.ok ? '' : refused.errors[0]).toContain('21 custom block types')
  })

  it('counts only the well-formed types towards the limit, and still says which are not', async () => {
    const result = await parseModel({ ...defining(20), blocks: [...defining(20).blocks, { type: 'noLabel' }] }, [core])
    expect(result.ok && result.model.blocks).toHaveLength(20)
    expect(result.ok && result.warnings.join(' ')).toContain('blocks[20]')
  })

  it('keeps every type of a diagram already in use when asked to', async () => {
    const result = await parseModel(defining(23, ['block23']), [core], { keepExtraBlockTypes: true })
    expect(result.ok && result.model.blocks).toHaveLength(23)
    expect(result.ok && result.warnings).toEqual([])
  })
})

describe('the comments a file carries', () => {
  const comment = { id: 'c1', target: 'db1', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'Do we need a read replica before launch?' }

  it('keeps the comments a file carries, with everything they say', async () => {
    const commented = { ...diagram(), comments: [comment] }

    expect(await parseModel(commented, [core])).toEqual({ ok: true, model: { ...commented, packs: [CORE] }, warnings: [] })
  })

  it('leaves the comments out of a file that has none', async () => {
    const result = await parseModel(diagram(), [core])

    expect(result.ok && 'comments' in result.model).toBe(false)
  })

  it('refuses a comment with no words, none to pin to, or more words than a comment holds', async () => {
    const noText = { ...diagram(), comments: [{ id: 'c1', target: 'db1', author: 'Asha', at: '2026-12-13T10:15:00Z' }] }
    expect(await parseModel(noText, [core])).toMatchObject({ ok: false })

    const noTarget = { ...diagram(), comments: [{ id: 'c1', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'Words.' }] }
    expect(await parseModel(noTarget, [core])).toMatchObject({ ok: false })

    const long = { ...diagram(), comments: [{ id: 'c1', target: 'db1', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'x'.repeat(501) }] }
    expect(await parseModel(long, [core])).toMatchObject({ ok: false })
  })
})

describe('parseModel', () => {
  it('accepts a well-formed diagram and hands it back with core listed among its packs', async () => {
    expect(await parseModel(diagram(), [core])).toEqual({ ok: true, model: { ...diagram(), packs: [CORE] }, warnings: [] })
  })

  it('keeps the version a file gives core, and any pack it lists', async () => {
    const withPacks = { ...diagram(), packs: [{ id: 'core', version: '0.1.0' }, { id: 'other' }] }

    expect(await parseModel(withPacks, [core])).toEqual({ ok: true, model: withPacks, warnings: [] })
  })

  it('keeps every line of a note\'s words, and a connection drawn to it, as the file has them', async () => {
    const words = 'Who owns this?\n\nAsk on Tuesday.'
    const noted = { ...diagram(), nodes: [...diagram().nodes, { ...node('note1', 'note'), name: words }], edges: [...diagram().edges, edge('svc1', 'note1', {}, 'to-note')] }

    const result = await parseModel(noted, [core])

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings).toEqual([])
    expect(result.model.nodes.find((thing) => thing.id === 'note1')).toEqual({ id: 'note1', type: 'note', name: words, props: {} })
    expect(result.model.edges.map((link) => link.id)).toEqual(['svc1->db1', 'to-note'])
  })

  it('keeps the keys it does not know about, so a newer file loses nothing here', async () => {
    const newer = { ...diagram(), timelines: [{ id: 't1' }], settings: { grid: false } }

    expect(await parseModel(newer, [core])).toEqual({ ok: true, model: { ...newer, packs: [CORE] }, warnings: [] })
  })

  it('keeps the challenge a diagram names, known or not', async () => {
    const named = { ...diagram(), challenge: 'from-the-future' }

    expect(await parseModel(named, [core])).toEqual({ ok: true, model: { ...named, packs: [CORE] }, warnings: [] })
    expect(await parseModel({ ...diagram(), challenge: 'one-of-everything' }, [core])).toMatchObject({ ok: true, model: { challenge: 'one-of-everything' } })
  })

  it('keeps a block\'s group, layer and lock', async () => {
    const layers = [{ id: 'ingestion', name: 'Ingestion', order: 1, orientation: 'column' }]
    const grouped = { ...diagram(), layers, nodes: [node('zone-raw', 'group'), { ...node('svc1', 'service'), parent: 'zone-raw', layer: 'ingestion', locked: true }, node('db1', 'database')] }

    const result = await parseModel(grouped, [core])

    expect(result.ok && result.model.nodes.find((block) => block.id === 'svc1')).toMatchObject({ parent: 'zone-raw', layer: 'ingestion', locked: true })
    expect(result.ok && result.model.layers).toEqual(layers)
    expect(result.ok && result.warnings).toEqual([])
  })

  it('keeps where each value came from, and whether a person confirmed it', async () => {
    const blockEvidence = { instances: { origin: 'inferred' as const, tool: 'outline import', confidence: 0.4, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }
    const linkEvidence = { timeoutMs: { origin: 'generated' as const, actor: 'agent' } }
    const marked = { ...diagram(), nodes: [{ ...node('svc1', 'service'), evidence: blockEvidence }, node('db1', 'database')], edges: [{ ...edge('svc1', 'db1'), evidence: linkEvidence }] }

    const result = await parseModel(marked, [core])

    expect(result.ok && result.model.nodes[0]?.evidence).toEqual(blockEvidence)
    expect(result.ok && result.model.edges[0]?.evidence).toEqual(linkEvidence)
  })

  it('reads an old evidence question key in its stable form, keeping the drawing’s own names', async () => {
    // The actor holds a line break: schema-valid, and it must not survive in the key.
    const legacy = `core:core-unconfirmed-evidence:warn:instances was inferred by Private\nTeam with confidence 0.6, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
    const stable = `core:core-unconfirmed-evidence:warn:instances was inferred, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
    const note = { [legacy]: 'Waiting on the owner.' }
    const marked = {
      ...diagram(),
      nodes: [{ ...node('svc1', 'service'), evidence: { instances: { origin: 'inferred' as const, tool: 'outline import', confidence: 0.6 } } }],
      edges: [],
      comments: [{ id: 'c1', target: legacy, author: 'Ada', at: '2026-12-18T00:00:00Z', text: 'One look.' }],
      dismissalNotes: note,
      reviewBaseline: { at: '2026-12-18', by: 'Ada', snapshot: JSON.stringify({ nodes: [{ id: 'svc1', name: 'Orders by Ada' }], dismissalNotes: note }) },
    }

    const result = await parseModel(marked, [core])

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.comments?.[0]?.target).toBe(stable)
    expect(Object.keys(result.model.dismissalNotes ?? {})).toEqual([stable])
    const baseline = JSON.parse(result.model.reviewBaseline!.snapshot) as { nodes: { name: string }[]; dismissalNotes: Record<string, string> }
    expect(baseline.nodes[0]?.name).toBe('Orders by Ada')
    expect(Object.keys(baseline.dismissalNotes)).toEqual([stable])
  })

  it('keeps both reasons when two old evidence keys settle on one', async () => {
    const legacy = (actor: string) => `core:core-unconfirmed-evidence:warn:instances was inferred by ${actor}, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
    const marked = {
      ...diagram(),
      nodes: [{ ...node('svc1', 'service'), evidence: { instances: { origin: 'inferred' as const } } }],
      edges: [],
      dismissalNotes: { [legacy('Ada')]: 'Owner is away.', [legacy('Ada again')]: 'Accepted for now.' },
    }

    const result = await parseModel(marked, [core])

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.values(result.model.dismissalNotes ?? {})).toEqual(['Owner is away.\nAccepted for now.'])
  })

  it('refuses an evidence field that is present but empty', async () => {
    const marked = {
      ...diagram(),
      nodes: [{ ...node('svc1', 'service'), evidence: { instances: { origin: 'inferred' as const, tool: '' } } }],
    }

    const result = await parseModel(marked, [core])

    expect(result.ok).toBe(false)
    expect(!result.ok && result.errors.join(' ')).toContain('tool')
  })

  it('keeps that a block only stands for one drawn in full in another diagram', async () => {
    const result = await parseModel({ ...diagram(), nodes: [node('svc1', 'service'), { ...node('db1', 'database'), standIn: true }] }, [core])

    expect(result.ok && result.model.nodes.find((block) => block.id === 'db1')?.standIn).toBe(true)
    // A block that is not one says nothing about it in the file.
    expect(result.ok && result.model.nodes[0]).toEqual(node('svc1', 'service'))
  })

  it('keeps which block a stand-in stands for, in which diagram', async () => {
    const result = await parseModel(
      {
        ...diagram(),
        nodes: [node('svc1', 'service'), { ...node('db1', 'database'), standIn: { diagram: 'd_top', block: 'api' } }],
      },
      [core],
    )

    expect(result.ok && result.model.nodes.find((block) => block.id === 'db1')?.standIn).toEqual({ diagram: 'd_top', block: 'api' })
  })

  it('refuses a stand-in that does not name both the diagram and the block', async () => {
    const withoutBlock = await parseModel({ ...diagram(), nodes: [{ ...node('db1', 'database'), standIn: { diagram: 'd_top' } }] }, [core])
    const withANumber = await parseModel({ ...diagram(), nodes: [{ ...node('db1', 'database'), standIn: { diagram: 'd_top', block: 7 } }] }, [core])

    expect(withoutBlock.ok).toBe(false)
    expect(withANumber.ok).toBe(false)
  })

  it('keeps the named views of a block, with what they show and open', async () => {
    const viewing = { ...diagram(), nodes: [node('svc1', 'service'), { ...node('db1', 'database'), views: [{ label: 'Deployment', diagram: 'dk2j4' }] }] }

    const result = await parseModel(viewing, [core])

    expect(result.ok && result.model.nodes.find((block) => block.id === 'db1')?.views).toEqual([{ label: 'Deployment', diagram: 'dk2j4' }])
    expect(result.ok && result.warnings).toEqual([])
  })

  it('refuses a named view that says nothing it opens, the way it refuses a stand-in half said', async () => {
    const withoutDiagram = await parseModel({ ...diagram(), nodes: [{ ...node('svc1', 'service'), views: [{ label: 'Deployment' }] }] }, [core])
    const withAnEmptyLabel = await parseModel({ ...diagram(), nodes: [{ ...node('svc1', 'service'), views: [{ label: '', diagram: 'dk2j4' }] }] }, [core])
    const withAnExtraKey = await parseModel({ ...diagram(), nodes: [{ ...node('svc1', 'service'), views: [{ label: 'Deployment', diagram: 'dk2j4', corner: true }] }] }, [core])

    expect(withoutDiagram.ok).toBe(false)
    expect(withAnEmptyLabel.ok).toBe(false)
    expect(withAnExtraKey.ok).toBe(false)
  })

  it('keeps which diagram a block opens', async () => {
    const linked = { ...diagram(), nodes: [node('svc1', 'service'), { ...node('db1', 'database'), opens: 'dk2j4' }] }

    const result = await parseModel(linked, [core])

    expect(result.ok && result.model.nodes.find((block) => block.id === 'db1')?.opens).toBe('dk2j4')
    expect(result.ok && result.warnings).toEqual([])
  })

  it('warns about a layer the diagram does not define, and draws nothing for it', async () => {
    const stray = { ...diagram(), layers: [{ id: 'ingestion', name: 'Ingestion' }], nodes: [{ ...node('svc1', 'service'), layer: 'ghost' }, node('db1', 'database')] }

    const result = await parseModel(stray, [core])

    expect(result.ok && result.warnings).toEqual(['nodes[0]: "layer" names "ghost", which is not one of the diagram\'s layers, so it is ignored'])
    // The name stays in the file, in case the layer comes from a pack that is not here.
    expect(result.ok && result.model.nodes[0]?.layer).toBe('ghost')
  })

  it('gives each layer its place and its direction when a file leaves them out, puts them in order, and keeps keys it does not know', async () => {
    // Ingestion says it comes fifth. Storage says nothing, so it takes its place in the list, which is first.
    const handWritten = { ...diagram(), layers: [{ id: 'ingestion', name: 'Ingestion', order: 5, orientation: 'row', colour: '#123456' }, { id: 'storage', name: 'Storage' }] }

    const result = await parseModel(handWritten, [core])

    expect(result.ok && result.model.layers).toEqual([
      { id: 'storage', name: 'Storage', order: 1, orientation: 'column' },
      { id: 'ingestion', name: 'Ingestion', order: 5, orientation: 'row', colour: '#123456' },
    ])
  })

  it('leaves the layers out of a file that has none', async () => {
    const result = await parseModel(minimal(), [core])

    expect(result.ok && 'layers' in result.model).toBe(false)
  })

  it('refuses two layers that share an id', async () => {
    const twice = { ...diagram(), layers: [{ id: 'ingestion', name: 'Ingestion' }, { id: 'ingestion', name: 'Ingestion again' }] }

    expect(await parseModel(twice, [core])).toEqual({ ok: false, errors: ['two layers share the id "ingestion"'] })
  })

  it('says what is wrong with a layer, as it does for anything else', async () => {
    expect(await parseModel({ ...diagram(), layers: [{ name: 'Ingestion' }] }, [core])).toEqual({ ok: false, errors: ['layers[0]: is missing "id"'] })
    expect(await parseModel({ ...diagram(), layers: [{ id: 'ingestion', name: 'Ingestion', orientation: 'sideways' }] }, [core])).toEqual({
      ok: false,
      errors: ['layers[0].orientation: must be one of "column", "row"'],
    })
  })

  it('says what is wrong, and where, in plain words', async () => {
    const broken = {
      ...diagram(),
      nodes: [node('db1', 'database', { replicas: 'two' }), { id: 'svc1', type: 'service', name: 7 }],
      edges: [],
    }

    expect(await parseModel(broken, [core])).toEqual({
      ok: false,
      errors: ['nodes[0].props.replicas: must be integer', 'nodes[1].name: must be string'],
    })
  })

  it('reads well when a property may be a number or nothing', async () => {
    const tooCasual = { ...diagram(), nodes: [node('cache1', 'cache', { ttlSeconds: 'soon' })], edges: [] }

    expect(await parseModel(tooCasual, [core])).toEqual({ ok: false, errors: ['nodes[0].props.ttlSeconds: must be integer or null'] })
  })

  it('names a value that is not one of the allowed choices', async () => {
    const broken = { ...diagram(), edges: [edge('svc1', 'db1', { call: 'whenever' })] }

    expect(await parseModel(broken, [core])).toEqual({
      ok: false,
      errors: ['edges[0].props.call: must be one of "sync", "async"'],
    })
  })

  it('keeps how a connection is drawn and its label', async () => {
    const drawn = { ...diagram(), edges: [{ ...edge('svc1', 'db1'), line: 'curved', label: 'orders' }] }

    const result = await parseModel(drawn, [core])

    expect(result.ok && result.model.edges[0]).toMatchObject({ line: 'curved', label: 'orders' })
  })

  it('says what the bound is when a number is outside it', async () => {
    const tooFew = { ...diagram(), nodes: [node('svc1', 'service', { instances: 0 })], edges: [] }
    expect(await parseModel(tooFew, [core])).toEqual({ ok: false, errors: ['nodes[0].props.instances: must be at least 1'] })
  })

  it('loads without a connection that points at a block that is not there, and says so', async () => {
    const dangling = { ...diagram(), edges: [edge('svc1', 'db9', {}, 'lost'), edge('svc9', 'db1', {}, 'gone'), edge('svc1', 'db1', {}, 'kept')] }

    const result = await parseModel(dangling, [core])

    expect(result).toEqual({
      ok: true,
      warnings: [
        'edges[0]: connects to "db9", which is not a block, so the connection is left out',
        'edges[1]: connects from "svc9", which is not a block, so the connection is left out',
      ],
      model: expect.any(Object),
    })
    expect(result.ok && result.model.edges.map((connection) => connection.id)).toEqual(['kept'])
  })

  it('leaves a block at the top level when its parent is not there, is not a group, or is the block itself, and says so', async () => {
    const lost = {
      ...diagram(),
      nodes: [{ ...node('svc1', 'service'), parent: 'nowhere' }, { ...node('db1', 'database'), parent: 'db1' }, { ...node('svc2', 'service'), parent: 'db1' }],
    }

    const result = await parseModel(lost, [core])

    expect(result).toEqual({
      ok: true,
      warnings: [
        'nodes[0]: "parent" names "nowhere", which is not in the diagram, so the block is left at the top level',
        'nodes[1]: "parent" names the block itself, so the block is left at the top level',
        'nodes[2]: "parent" names "db1", which is not a group, so the block is left at the top level',
      ],
      model: expect.any(Object),
    })
    expect(result.ok && result.model.nodes.every((block) => block.parent === undefined)).toBe(true)
  })

  it('breaks a loop of groups, leaving each of them at the top level', async () => {
    const loop = {
      ...diagram(),
      edges: [],
      nodes: [
        { ...node('zone-a', 'group'), parent: 'zone-b' },
        { ...node('zone-b', 'group'), parent: 'zone-c' },
        { ...node('zone-c', 'group'), parent: 'zone-a' },
      ],
    }

    const result = await parseModel(loop, [core])

    expect(result.ok && result.warnings).toHaveLength(3)
    expect(result.ok && result.warnings[0]).toBe('nodes[0]: following "parent" from "zone-a" comes back to a group it was already in, so the block is left at the top level')
    expect(result.ok && result.model.nodes.map((block) => block.parent)).toEqual([undefined, undefined, undefined])
  })

  it('puts every group before the blocks inside it, keeping the order of the file as far as it can', async () => {
    const scrambled = { ...diagram(), nodes: [{ ...node('db1', 'database'), parent: 'zone-raw' }, node('svc1', 'service'), node('zone-raw', 'group')] }

    const result = await parseModel(scrambled, [core])

    expect(result.ok && result.model.nodes.map((block) => block.id)).toEqual(['svc1', 'zone-raw', 'db1'])
    expect(result.ok && result.warnings).toEqual([])
  })

  it('refuses two elements that share an id', async () => {
    const twice = { ...diagram(), edges: [edge('svc1', 'db1', { call: 'async' }, 'svc1')] }

    expect(await parseModel(twice, [core])).toEqual({ ok: false, errors: ['two elements share the id "svc1"'] })
  })

  it('refuses a diagram saved by another version of the format with detected, supported, and recovery guidance', async () => {
    const newer = Object.freeze({ ...diagram(), version: 2 })
    const newerBefore = JSON.stringify(newer)
    expect(await parseModel(newer, [core])).toEqual({
      ok: false,
      errors: [
        'version: unsupported diagram version 2 (supported: 1).\nKeep the original file unchanged. Upgrade Sruja to a release that supports version 2, or restore a backup saved in version 1.',
      ],
    })
    expect(JSON.stringify(newer)).toBe(newerBefore)

    expect(await parseModel({ ...diagram(), version: 0 }, [core])).toEqual({
      ok: false,
      errors: [
        'version: unsupported diagram version 0 (supported: 1).\nKeep the original file unchanged. Open it in a release that supports version 0 to upgrade a copy, or restore a backup saved in version 1.',
      ],
    })

    for (const [value, shown] of [
      ['1', '"1"'],
      ['2', '"2"'],
      [1.5, '1.5'],
      [null, 'null'],
      [true, 'true'],
      [[], 'an array'],
      [{}, 'an object'],
    ] as const) {
      const result = await parseModel({ ...diagram(), version: value }, [core])
      expect(result).toEqual({
        ok: false,
        errors: [
          `version: unsupported diagram version ${shown} (supported: 1).\nKeep the original file unchanged. Check that it is a diagram file, upgrade Sruja if it came from a newer release, or restore a backup saved in version 1.`,
        ],
      })
    }
  })

  it('sanitizes long or control-character version values and puts the version error first', async () => {
    const noisy = await parseModel({ ...diagram(), version: `2\n${'x'.repeat(60)}` }, [core])
    expect(noisy.ok).toBe(false)
    if (!noisy.ok) {
      expect(noisy.errors[0]).toContain(`unsupported diagram version "2 ${'x'.repeat(38)}…" (supported: 1).`)
      expect(noisy.errors[0]).toContain('Keep the original file unchanged.')
    }

    const withOtherErrors = await parseModel({ version: 2, nodes: [{ id: 'a' }] }, [core])
    expect(withOtherErrors.ok).toBe(false)
    if (!withOtherErrors.ok) {
      expect(withOtherErrors.errors.length).toBeGreaterThan(1)
      expect(withOtherErrors.errors[0]).toContain('unsupported diagram version 2 (supported: 1).')
    }
  })

  it('refuses something that is not a diagram at all', async () => {
    for (const input of [null, [], 'a picture of a database', 42]) {
      expect(await parseModel(input, [core])).toEqual({ ok: false, errors: ['the diagram: must be object'] })
    }
  })

  it('lists core first even when a file leaves it out', async () => {
    const withPacks = { ...diagram(), packs: [{ id: 'privacy', version: '1.0.0' }, { id: 'other' }] }

    expect(await parseModel(withPacks, [core])).toEqual({ ok: true, model: { ...withPacks, packs: [CORE, ...withPacks.packs] }, warnings: [] })
    expect(await parseModel({ ...diagram(), packs: [] }, [core])).toEqual({ ok: true, model: { ...diagram(), packs: [CORE] }, warnings: [] })
    expect(await parseModel(minimal(), [core])).toEqual({
      ok: true,
      model: { version: 1, nodes: [{ id: 'a', type: 'service', name: 'A', props: {} }], edges: [], layout: { a: expect.any(Object) }, dismissed: [], packs: [CORE] },
      warnings: [],
    })
  })

  it('refuses a list of packs that is not a list of ids', async () => {
    expect(await parseModel({ ...diagram(), packs: 'privacy' }, [core])).toEqual({ ok: false, errors: ['packs: must be array'] })
    expect(await parseModel({ ...diagram(), packs: [{ id: 5 }] }, [core])).toEqual({ ok: false, errors: ['packs[0].id: must be string'] })
  })

  it('refuses a saved position that is not a full rectangle', async () => {
    const clipped = { ...diagram(), layout: { svc1: { x: 0, y: 0, w: 200 } } }

    expect(await parseModel(clipped, [core])).toEqual({ ok: false, errors: ['layout.svc1: is missing "h"'] })
  })

  it('fills in what a hand-written file leaves out', async () => {
    expect(await parseModel(minimal(), [core])).toEqual({
      ok: true,
      model: { version: 1, nodes: [{ id: 'a', type: 'service', name: 'A', props: {} }], edges: [], layout: { a: { x: 40, y: 40, w: 200, h: 64 } }, dismissed: [], packs: [CORE] },
      warnings: [],
    })
  })

  it('places blocks with no saved position beside the ones that have one', async () => {
    const somePlaced = {
      ...minimal(),
      nodes: [{ id: 'a', type: 'service', name: 'A' }, { id: 'b', type: 'service', name: 'B' }, { id: 'c', type: 'service', name: 'C' }],
      layout: { a: { x: 320, y: 140, w: 160, h: 80 } },
    }

    const result = await parseModel(somePlaced, [core])

    expect(result.ok && result.model.layout).toEqual({
      a: { x: 320, y: 140, w: 160, h: 80 },
      b: { x: 600, y: 40, w: 200, h: 64 },
      c: { x: 600, y: 144, w: 200, h: 64 },
    })
  })

  it('gives a group with nothing saved room for blocks, and puts blocks with nothing saved inside their group', async () => {
    const handWritten = {
      version: 1,
      nodes: [node('zone-raw', 'group'), { ...node('db1', 'database'), parent: 'zone-raw' }, node('svc1', 'service'), { ...node('svc2', 'service'), parent: 'zone-raw' }],
      edges: [],
    }

    const result = await parseModel(handWritten, [core])

    expect(result.ok && result.model.layout).toEqual({
      'zone-raw': { x: 40, y: 40, w: 480, h: 320 },
      db1: { x: 40, y: 40, w: 200, h: 64 },
      svc2: { x: 40, y: 144, w: 200, h: 64 },
      // Outside the group, below it.
      svc1: { x: 40, y: 400, w: 200, h: 64 },
    })
  })

  it('drops a saved position for a block that is not there', async () => {
    const stale = { ...minimal(), layout: { gone: { x: 1, y: 2, w: 3, h: 4 } } }

    const result = await parseModel(stale, [core])

    expect(result.ok && result.model.layout).toEqual({ a: { x: 40, y: 40, w: 200, h: 64 } })
  })

  it('keeps a property no pack defines and a block type no pack defines', async () => {
    const unusual = { ...minimal(), nodes: [{ id: 'a', type: 'mainframe', name: 'A', props: { mystery: true } }] }

    const result = await parseModel(unusual, [core])

    expect(result.ok && result.model.nodes).toEqual([{ id: 'a', type: 'mainframe', name: 'A', props: { mystery: true } }])
  })
})

describe('the flows in a file', () => {
  const browse = {
    id: 'flow1',
    name: 'Browse',
    steps: [
      { id: 's1', type: 'message', caption: 'The service calls the database.', edge: 'svc1->db1' },
      { id: 's2', type: 'note', caption: 'A note.', nodes: ['svc1'] },
    ],
  }

  it('are read and kept as they are', async () => {
    const result = await parseModel({ ...diagram(), flows: [browse] }, [core])

    expect(result).toEqual({ ok: true, model: { ...diagram(), flows: [browse], packs: [CORE] }, warnings: [] })
  })

  it('lose a name that is not in the diagram, with a warning, and the rest of the file loads', async () => {
    const stray = { id: 'flow1', name: 'Browse', steps: [{ id: 's1', type: 'timeout', caption: 'It times out.', edge: 'ghost-link', failedNodes: ['ghost'] }] }

    const result = await parseModel({ ...diagram(), flows: [stray] }, [core])

    expect(result.ok && result.model.flows).toEqual([{ ...stray, steps: [{ id: 's1', type: 'timeout', caption: 'It times out.' }] }])
    expect(result.ok && result.warnings).toEqual([
      'flows[0].steps[0]: names "ghost", which is not a block in the diagram, so it is left out',
      'flows[0].steps[0]: travels along "ghost-link", which is not a connection in the diagram, so that is left out',
    ])
  })

  it('say what is wrong with a step, as with anything else', async () => {
    const broken = { ...diagram(), flows: [{ id: 'flow1', name: 'Browse', steps: [{ id: 's1', type: 'note' }] }] }

    expect(await parseModel(broken, [core])).toEqual({ ok: false, errors: ['flows[0].steps[0]: is missing "caption"'] })
  })

  it('load a kind of step this version does not know as a note, and say so', async () => {
    const newer = { ...diagram(), flows: [{ id: 'flow1', name: 'Browse', steps: [{ id: 's1', type: 'hologram', caption: 'Look here.' }] }] }

    const result = await parseModel(newer, [core])

    expect(result.ok && result.model.flows?.[0]?.steps[0]?.type).toBe('note')
    expect(result.ok && result.warnings).toEqual(['flows[0].steps[0]: is of the kind "hologram", which this version does not know, so it is shown as a note'])
  })

  it('leave the list out of a file that has none, and keep keys they do not know', async () => {
    const none = await parseModel({ ...diagram(), flows: [] }, [core])
    expect(none.ok && 'flows' in none.model).toBe(false)

    const withKey = await parseModel({ ...diagram(), flows: [{ ...browse, colour: 'blue' }] }, [core])
    const keptKey = withKey.ok ? (withKey.model.flows?.[0] as { colour?: string } | undefined) : undefined
    expect(keptKey?.colour).toBe('blue')
  })

  it('survive being saved and opened again', async () => {
    const first = await parseModel({ ...diagram(), flows: [browse] }, [core])

    const again = await parseModel(JSON.parse(JSON.stringify(first.ok ? first.model : null)), [core])

    expect(again).toEqual(first)
  })
})

describe('the level a diagram is drawn at', () => {
  it('keeps the level the file names', async () => {
    const at = { ...diagram(), level: 'containers' }

    expect(await parseModel(at, [core])).toEqual({ ok: true, model: { ...at, packs: [CORE] }, warnings: [] })
  })

  it('leaves a level this version does not know out, and says so', async () => {
    const newer = { ...diagram(), level: 'service-map' }

    const result = await parseModel(newer, [core])

    expect(result.ok && result.model.level).toBeUndefined()
    expect(result.ok && result.warnings).toEqual(['level: is "service-map", which this version does not know, so it is left out'])
  })

  it('leaves the level out of a file that names none', async () => {
    const opened = await parseModel(minimal(), [core])

    expect(opened.ok && 'level' in opened.model).toBe(false)
  })
})
