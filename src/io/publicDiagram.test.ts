import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as aws } from '../packs/aws/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { publicCopyOf } from './publicDiagram.ts'
import { readPublicDiagram } from './publicDiagramRead.ts'

const meta = { title: 'Checkout', licence: 'CC-BY-4.0' } as const
const whole = (target: object, source: object) => Object.assign(target, source)

it('keeps the drawing and its settings, and counts what it left out', () => {
  const source = model(
    [node('api', 'service', { instances: 3 }), node('db', 'database', { replicas: 2 }), node('g', 'group', { kind: 'zone' }), node('n', 'note', {})],
    [edge('api', 'db', { timeoutMs: 2000, retries: 0, protocol: '' }), edge('api', 'n', {})],
    ['core-no-timeout:api->db'],
  )
  source.nodes[0]!.parent = 'g'
  source.nodes[0]!.layer = 'ingest'
  source.nodes[1]!.layer = 'gone'
  source.nodes[0]!.about = { repository: 'https://github.com/acme/api' }
  source.comments = [{ id: 'c1', target: 'api', author: 'x', at: '2026-01-01T00:00:00Z', text: 'secret' }]
  source.layers = [{ id: 'ingest', name: 'Ingest', order: 0, orientation: 'column' }]
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok).toBe(true)
  if (!copy.ok) return
  const { diagram, leftOut } = copy
  expect(diagram.format).toBe('sruja-public-diagram')
  expect(diagram.version).toBe(1)
  expect(diagram.title).toBe('Checkout')
  expect(diagram.licence).toBe('CC-BY-4.0')
  expect(diagram.nodes.map(n => [n.id, n.type, n.name, n.props, n.parent, n.layer])).toEqual([
    ['n1', 'service', 'api', { instances: 3 }, 'n3', 'l1'],
    ['n2', 'database', 'db', { replicas: 2 }, undefined, undefined],
    ['n3', 'group', 'g', { kind: 'zone' }, undefined, undefined],
  ])
  expect(diagram.nodes[0]!.layout).toEqual(source.layout.api)
  expect(diagram.edges).toEqual([{ id: 'e1', from: 'n1', to: 'n2', props: { timeoutMs: 2000, retries: 0, protocol: '' } }])
  expect(diagram.layers).toEqual([{ id: 'l1', name: 'Ingest', order: 0, orientation: 'column' }])
  expect(diagram.packs).toEqual([{ id: 'core', version: core.version }])
  expect(leftOut).toEqual({ notes: 1, connections: 1, comments: 1, about: 1, dismissed: 1, layers: 1 })
  expect(JSON.stringify(diagram)).not.toMatch(/acme|secret|core-no-timeout|->|gone/)
})

it('keeps a line style, a label and an outline, and drops a parent that is not a group', () => {
  const source = model([node('a', 'service', {}), node('b', 'queue', {})], [edge('a', 'b', { interaction: 'sends' }, 'x')])
  source.nodes[0]!.outline = 'hexagon'
  source.nodes[1]!.parent = 'a'
  source.edges[0]!.line = 'straight'
  source.edges[0]!.label = 'orders'
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok && copy.diagram.nodes.map(n => [n.id, n.outline, n.parent])).toEqual([['n1', 'hexagon', undefined], ['n2', undefined, undefined]])
  expect(copy.ok && copy.diagram.edges).toEqual([{ id: 'e1', from: 'n1', to: 'n2', line: 'straight', label: 'orders', props: { interaction: 'sends' } }])
})

it('leaves out a null and a value its field would not take, and counts it', () => {
  const source = model([node('a', 'service', {})], [])
  source.nodes = [node('a', 'service', { instances: 9, timeoutMs: null, who: ' Dilbert ' })]
  source.edges = [edge('a', 'a', { timeoutMs: null, circuitBreaker: 'false' })]
  const copy = publicCopyOf(source, { title: 'T', licence: 'CC0-1.0' }, [core])
  expect(copy.ok && copy.diagram.nodes[0]!.props).toEqual({ instances: 9 })
  expect(copy.ok && copy.diagram.edges[0]!.props).toEqual({})
  expect(copy.ok && copy.leftOut).toEqual({ properties: 2 })
})

it('refuses, and says what stopped it', () => {
  const title = { title: 'T', licence: 'CC0-1.0' } as const
  expect(publicCopyOf(model([], []), title, [core])).toEqual({ ok: false, refusal: { reason: 'empty' } })
  expect(publicCopyOf(model([node('n', 'note', {})]), title, [core])).toEqual({ ok: false, refusal: { reason: 'empty' } })
  expect(publicCopyOf(model([node('a', 'service', {})]), { title: '  ', licence: 'CC0-1.0' }, [core])).toEqual({ ok: false, refusal: { reason: 'title' } })
  expect(publicCopyOf(model([node('a', 'service', {})]), { title: 'x'.repeat(81), licence: 'CC0-1.0' }, [core])).toEqual({ ok: false, refusal: { reason: 'title' } })
  expect(publicCopyOf(model([node('a', 'payments', {}), node('b', 'ledger', {})]), title, [core])).toEqual({ ok: false, refusal: { reason: 'custom-type', types: ['payments', 'ledger'] } })
  const long = model([node('a', 'service', {})], [])
  long.nodes[0]!.name = 'a'.repeat(121)
  expect(publicCopyOf(long, title, [core])).toEqual({ ok: false, refusal: { reason: 'text', id: 'a' } })
  const tabbed = model([node('a', 'service', {})], [edge('a', 'a', {}, 'x')])
  tabbed.nodes[0]!.name = 'Payments\tdb'
  tabbed.edges[0]!.label = 'a\u202Eb'
  expect(publicCopyOf(tabbed, title, [core])).toEqual({ ok: false, refusal: { reason: 'text', id: 'a' } })
  const labelled = model([node('a', 'service', {})], [edge('a', 'a', {}, 'x')])
  labelled.edges[0]!.label = 'a\u202Eb'
  expect(publicCopyOf(labelled, title, [core])).toEqual({ ok: false, refusal: { reason: 'text', id: 'x' } })
  const many = model(Array.from({ length: 201 }, (_, i) => node(`b${i}`, 'service', {})), [])
  expect(publicCopyOf(many, title, [core])).toEqual({ ok: false, refusal: { reason: 'limit', limit: 'blocks' } })
  const linked = model([node('a', 'service', {}), node('b', 'service', {})], Array.from({ length: 301 }, (_, i) => edge('a', 'b', {}, `x${i}`)))
  expect(publicCopyOf(linked, title, [core])).toEqual({ ok: false, refusal: { reason: 'limit', limit: 'connections' } })
  const far = model([node('a', 'service', {})], [])
  far.layout['a'] = { x: 100_001, y: 0, w: 200, h: 64 }
  expect(publicCopyOf(far, title, [core])).toEqual({ ok: false, refusal: { reason: 'limit', limit: 'position' } })
  const thin = model([node('a', 'service', {})], [])
  thin.layout['a'] = { x: 0, y: 0, w: 0, h: 64 }
  expect(publicCopyOf(thin, title, [core]).ok).toBe(false)
})

it('lists the built-in packs a copy needs, core first, with their installed versions', () => {
  const listed = model([node('a', 'service', {}), node('b', 'ec2', {})], [], [], [{ id: 'aws', version: 'MARKER-version' }, { id: 'core', version: 'MARKER-core' }, { id: 'ghost', version: '9.9.9' }])
  const copy = publicCopyOf(listed, meta, [core, aws])
  expect(copy.ok && copy.diagram.packs).toEqual([{ id: 'core', version: core.version }, { id: 'aws', version: aws.version }])
  const unlisted = model([node('b', 'ec2', {})], [], [], [{ id: 'core', version: core.version }])
  const needed = publicCopyOf(unlisted, meta, [core, aws])
  expect(needed.ok && needed.diagram.packs).toEqual([{ id: 'core', version: core.version }, { id: 'aws', version: aws.version }])
  const read = needed.ok ? readPublicDiagram(JSON.parse(JSON.stringify(needed.diagram)), [core, aws]) : { ok: false }
  expect(read.ok).toBe(true)
})

it('keeps what an older connection meant by call, and never counts call', () => {
  const source = model([node('a', 'service', {}), node('b', 'queue', {})], [edge('a', 'b', { call: 'async' }, 'x'), edge('b', 'a', { call: 'sync' }, 'y'), edge('a', 'b', { call: 'async', interaction: 'reads' }, 'z')])
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok && copy.diagram.edges.map(e => e.props)).toEqual([{ interaction: 'sends' }, {}, { interaction: 'reads' }])
  expect(copy.ok && copy.leftOut).toEqual({})
})

it('counts everything it left out, by kind', () => {
  const source = model([node('a', 'service', {})], [edge('a', 'a', {}, 'x')], ['rule:target'])
  source.nodes[0]!.notes = 'a note on the block'
  source.nodes[0]!.opens = 'd2'
  source.nodes[0]!.views = [{ label: 'Deployed', diagram: 'd3' }]
  source.nodes[0]!.standIn = { diagram: 'd4', block: 'b' }
  whole(source, {
    comments: [{ id: 'c', target: 'a', author: 'x', at: 't', text: 'w' }], about: { owner: 'x' }, decisions: [{ id: 'd', target: 'a', statement: 's', status: 'accepted' }],
    responsibilities: [{ aspect: 'a', responsible: 'r' }], policies: [{}], enabledRules: ['core-no-owner'], flows: [{}],
    deployed: { scope: 'x', mappings: {}, ignored: [] }, resourceMatches: [{}, {}], linkedSystems: [{ block: 'a', link: 'L' }],
    checked: { by: 'x', at: 't' }, reviewBaseline: { at: 't', by: 'x', snapshot: 's' }, overview: { purpose: 'p' },
    blocks: [{}], blockSources: {}, blockShapes: {}, concerns: [{}, {}], externalLinks: [{ url: 'https://x' }], aFieldOfTheFuture: { a: 1 },
  })
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok).toBe(true)
  if (!copy.ok) return
  expect(copy.leftOut).toEqual({
    notes: 1, markers: 3, concerns: 2, comments: 1, about: 1, externalLinks: 1, responsibilities: 1, decisions: 1, policies: 2, scenarios: 1,
    dismissed: 1, deployed: 4, checked: 2, overview: 1, definitions: 1, other: 1,
  })
})

it('keeps how the author routed a connection by hand', () => {
  const source = model([node('a', 'service', {}), node('b', 'queue', {})], [edge('a', 'b', {}, 'x')])
  source.edgeLayout = { x: { from: { side: 'left', offset: 0.25 }, waypoints: [{ x: 10, y: 20 }, { x: 30, y: 40 }], labelAt: 0.5 } }
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok && copy.diagram.edges[0]!.routing).toEqual({ from: { side: 'left', offset: 0.25 }, waypoints: [{ x: 10, y: 20 }, { x: 30, y: 40 }], labelAt: 0.5 })
  expect(copy.ok && copy.leftOut).toEqual({})
})

it('leaves out a route it cannot carry, and counts it', () => {
  const source = model([node('a', 'service', {}), node('b', 'queue', {})], [edge('a', 'b', {}, 'x'), edge('b', 'a', {}, 'y'), edge('a', 'b', {}, 'z'), edge('b', 'a', {}, 'w')])
  whole(source, { edgeLayout: {
    x: { waypoints: Array.from({ length: 13 }, () => ({ x: 1, y: 1 })) },
    y: { to: { side: 'diagonal' } },
    z: { waypoints: [{ x: 1e9, y: 0 }] },
    w: { labelAt: 1.5 },
  } })
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok && copy.diagram.edges.map(e => e.routing)).toEqual([undefined, undefined, undefined, undefined])
  expect(copy.ok && copy.leftOut).toEqual({ routing: 4 })
})

it('writes layers in their order, with a whole number and a direction the editor draws', () => {
  const source = model([node('a', 'service', {})], [])
  whole(source, { layers: [{ id: 'b', name: 'Second', order: 1.5, orientation: 'column' }, { id: 'a', name: 'First', order: -1, orientation: 'diagonal' }] })
  source.nodes[0]!.layer = 'b'
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok && copy.diagram.layers).toEqual([{ id: 'l1', name: 'First', order: 0, orientation: 'column' }, { id: 'l2', name: 'Second', order: 1, orientation: 'column' }])
  expect(copy.ok && copy.diagram.nodes[0]!.layer).toBe('l2')
})

it('treats a blank label as no label', () => {
  const source = model([node('a', 'service', {})], [edge('a', 'a', { timeoutMs: 1 }, 'x')])
  source.edges[0]!.label = '   '
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok && copy.diagram.edges[0]!.label).toBeUndefined()
  expect(copy.ok && copy.leftOut).toEqual({})
})

it('carries no marker planted anywhere in the file', () => {
  const marker = 'MARKER-77c1'
  const source = model([node('a', 'service', {}), node('n', 'note', {})], [edge('a', 'a', {}, 'x')], [`${marker}:a`], [{ id: 'core', version: marker }])
  source.nodes[0]!.notes = marker
  source.nodes[0]!.about = { owner: marker }
  source.nodes[0]!.opens = marker
  source.nodes[0]!.evidence = { timeoutMs: { origin: 'human', actor: marker } }
  whole(source, {
    comments: [{ id: 'c', target: 'a', author: marker, at: 't', text: marker }], decisions: [{ id: 'd', target: 'a', statement: marker, status: 'accepted' }],
    deployed: { scope: marker, mappings: {}, ignored: [] }, checked: { by: marker, at: 't' }, overview: { purpose: marker }, externalLinks: [{ url: `https://${marker}` }],
  })
  source.layers = [{ id: 'L', name: 'Layer', order: 0, orientation: 'column' }]
  const copy = publicCopyOf(source, meta, [core])
  expect(copy.ok).toBe(true)
  if (!copy.ok) return
  expect(JSON.stringify(copy.diagram)).not.toContain(marker)
  expect(readPublicDiagram(JSON.parse(JSON.stringify(copy.diagram)), [core]).ok).toBe(true)
})

// The four modules of the public copy, as text. Read at build time, as the wording test reads the sources.
const sources = import.meta.glob<string>(['./publicDiagram*.ts', '!./**/*.test.ts'], { eager: true, query: '?raw', import: 'default' })

it('imports nothing from the canvas, the panels, the stores or React, so the service can run it', () => {
  expect(Object.keys(sources).sort()).toEqual(['./publicDiagram.ts', './publicDiagramFormat.ts', './publicDiagramOpen.ts', './publicDiagramRead.ts'])
  for (const [file, source] of Object.entries(sources)) {
    const paths = [...source.matchAll(/^import .*? from '([^']+)'/gm)].map(([, path]) => path!)
    expect(paths.length, file).toBeGreaterThan(0)
    for (const path of paths) expect(path, `${file} imports ${path}`).not.toMatch(/(^|\/)react|reactflow|\/canvas\/|\/panels\/|\/state\/|\/i18n\//)
  }
})
