import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { publicCopyOf } from './publicDiagram.ts'

const meta = { title: 'Checkout', licence: 'CC-BY-4.0' } as const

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
