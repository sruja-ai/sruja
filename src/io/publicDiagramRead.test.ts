import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as aws } from '../packs/aws/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { publicCopyOf } from './publicDiagram.ts'
import type { PublicDiagram } from './publicDiagramFormat.ts'
import { readPublicDiagram } from './publicDiagramRead.ts'

/** A copy the builder made, as text and back, so nothing in it is a live reference. */
function valid(): PublicDiagram {
  const copy = publicCopyOf(model([node('a', 'database', { replicas: 3 })], [edge('a', 'a', { timeoutMs: 2000 })]), { title: 'T', licence: 'CC0-1.0' }, [core])
  if (!copy.ok) throw new Error(copy.refusal.reason)
  return JSON.parse(JSON.stringify(copy.diagram)) as PublicDiagram
}

const read = (value: unknown) => readPublicDiagram(value, [core])
const bad = (change: (copy: PublicDiagram) => void, reason: string) => {
  const copy = valid()
  change(copy)
  const result = read(JSON.parse(JSON.stringify(copy)))
  expect(result).toEqual({ ok: false, reason: expect.stringContaining(reason) })
}
const whole = (target: object, source: object) => Object.assign(target, source)

it('reads a copy the builder made', () => {
  const copy = valid()
  expect(read(copy)).toEqual({ ok: true, diagram: copy })
  expect(read(JSON.parse(JSON.stringify(copy)))).toEqual({ ok: true, diagram: copy })
})

it('refuses the envelope, the format and the version', () => {
  bad(c => whole(c, { diagrams: [] }), 'the copy: a key that is not part of the format')
  bad(c => whole(c, { model: {} }), 'the copy: a key that is not part of the format')
  bad(c => whole(c, { format: 'sruja-model' }), 'format')
  bad(c => whole(c, { version: 2 }), 'version')
  bad(c => delete (c as Partial<PublicDiagram>).title, 'title is missing')
  bad(c => whole(c, { title: '' }), 'title')
  bad(c => whole(c, { licence: 'CC-BY-NC-4.0' }), 'licence')
})

it('refuses what is not a built-in pack, a list without core first, or a version that is not a version', () => {
  bad(c => { c.packs = [] }, 'packs')
  bad(c => { c.packs = [{ id: 'ghost', version: '1.0.0' }] }, 'packs[0]')
  bad(c => whole(c, { packs: [{ id: 'core', version: '1.0.0' }, { id: 'core' }] }), 'packs[1]')
  bad(c => { c.packs = [{ id: 'core' }, { id: 'core', version: '1.0.0' }] }, 'packs[1]')
  bad(c => whole(c, { packs: [{ id: 'core', version: '1.0.0', url: 'x' }] }), 'packs[0]')
  bad(c => whole(c, { packs: [{ id: 'core', version: 'MARKER\nnot a version' }] }), 'packs[0].version')
  bad(c => whole(c, { packs: [{ id: 'core', version: '1.0.0 MARKER' }] }), 'packs[0].version')
  bad(c => whole(c, { packs: [{ id: 'core', version: 'v1.0.0' }] }), 'packs[0].version')
  bad(c => whole(c, { packs: [{ id: 'core', version: '1.0' }] }), 'packs[0].version')
  bad(c => whole(c, { packs: [{ id: 'core', version: `1.0.0-${'x'.repeat(40)}` }] }), 'packs[0].version')
})

it('refuses a layer with a bad id, a long name, a hiding character or a field of its own', () => {
  const layer = { id: 'l1', name: 'Ingest', order: 0, orientation: 'column' }
  bad(c => whole(c, { layers: [{ ...layer, id: 'l0' }] }), 'layers[0].id')
  bad(c => whole(c, { layers: [{ ...layer, id: 'l1' }, { ...layer, id: 'l1', name: 'Raw' }] }), 'layers[1].id')
  bad(c => whole(c, { layers: [{ ...layer, name: 'x'.repeat(41) }] }), 'layers[0].name')
  bad(c => whole(c, { layers: [{ ...layer, name: 'In\u202Egest' }] }), 'layers[0].name')
  bad(c => whole(c, { layers: [{ ...layer, order: -1 }] }), 'layers[0].order')
  bad(c => whole(c, { layers: [{ ...layer, orientation: 'diagonal' }] }), 'layers[0].orientation')
  bad(c => whole(c, { layers: [{ ...layer, purpose: 'x' }] }), 'layers[0]')
})

it('refuses a node that is a note, a type no pack has, a reused id, or a name that hides text', () => {
  bad(c => { c.nodes[0]!.type = 'note' }, 'nodes[0].type')
  bad(c => { c.nodes[0]!.type = 'payments' }, 'nodes[0].type')
  bad(c => { c.nodes.push({ ...c.nodes[0]! }) }, 'nodes[1].id')
  bad(c => { c.nodes[0]!.id = 'n0' }, 'nodes[0].id')
  bad(c => { c.nodes[0]!.id = '__proto__' }, 'nodes[0].id')
  bad(c => { c.nodes[0]!.name = 'a\u202Eb' }, 'nodes[0].name')
  bad(c => { c.nodes[0]!.name = 'x'.repeat(121) }, 'nodes[0].name')
  bad(c => { c.nodes[0]!.name = ' ' }, 'nodes[0].name')
  bad(c => delete (c.nodes[0] as Partial<PublicDiagram['nodes'][number]>).name, 'nodes[0].name is missing')
})

it('refuses a setting that is text, unknown, of the wrong kind, out of range or not finite, without naming what it was given', () => {
  bad(c => { c.nodes[0]!.props.who = 'Dilbert' }, 'nodes[0].props: a setting this kind does not have')
  bad(c => { c.nodes[0]!.props.replicas = '3' }, 'nodes[0].props.replicas')
  bad(c => { c.nodes[0]!.props.replicas = 0 }, 'nodes[0].props.replicas')
  bad(c => { c.nodes[0]!.props = JSON.parse('{"replicas": 1e400}') }, 'nodes[0].props: a setting left empty')
  bad(c => { c.nodes[0]!.props = { replicas: 2.00001 } }, 'nodes[0].props.replicas')
  bad(c => { c.nodes[0]!.props = { kind: 'zone' } }, 'nodes[0].props: a setting this kind does not have')
  bad(c => { c.nodes[0]!.props = { stateful: 'yes' } }, 'nodes[0].props.stateful')
  bad(c => { c.nodes[0]!.props = { access: 'everyone' } }, 'nodes[0].props.access')
  bad(c => { c.edges[0]!.props.interaction = 'teleport' }, 'edges[0].props.interaction')
  bad(c => { c.edges[0]!.props.circuitBreaker = 'false' }, 'edges[0].props.circuitBreaker')
  bad(c => { c.edges[0]!.props.timeoutMs = -1 }, 'edges[0].props.timeoutMs')
  bad(c => { c.edges[0]!.props.call = 'async' }, 'edges[0].props: a setting this kind does not have')
  bad(c => whole(c.edges[0]!, { props: null }), 'edges[0].props')
})

it('refuses a block whose pack the copy does not list, even when the pack is built in', () => {
  const copy = valid()
  const result = readPublicDiagram(whole(copy, { nodes: [{ ...copy.nodes[0]!, type: 'ec2' }] }), [core, aws])
  expect(result).toEqual({ ok: false, reason: expect.stringContaining('nodes[0].type') })
})

it('keeps a route that is only places and sides, and refuses anything else in it', () => {
  const route = { from: { side: 'left', offset: 0.25 }, waypoints: [{ x: 10, y: 20 }], labelAt: 0.5 }
  const copy = valid()
  whole(copy.edges[0]!, { routing: route })
  const result = readPublicDiagram(JSON.parse(JSON.stringify(copy)), [core])
  expect(result.ok && result.diagram.edges[0]!.routing).toEqual(route)
  bad(c => whole(c.edges[0]!, { routing: whole({ ...route }, { via: 'x' }) }), 'edges[0].routing: a key that is not part of the format')
  bad(c => whole(c.edges[0]!, { routing: { ...route, from: { side: 'diagonal' } } }), 'edges[0].routing.from.side')
  bad(c => whole(c.edges[0]!, { routing: { ...route, from: { side: 'left', offset: 1.5 } } }), 'edges[0].routing.from.offset')
  bad(c => whole(c.edges[0]!, { routing: { ...route, labelAt: -0.5 } }), 'edges[0].routing.labelAt')
  bad(c => whole(c.edges[0]!, { routing: { ...route, waypoints: [{ x: 1e9, y: 0 }] } }), 'edges[0].routing.waypoints[0]')
  bad(c => whole(c.edges[0]!, { routing: { ...route, waypoints: Array.from({ length: 13 }, () => ({ x: 1, y: 1 })) } }), 'edges[0].routing.waypoints')
  bad(c => whole(c.edges[0]!, { routing: { ...route, waypoints: [{ x: 1, y: 0, depth: 2 }] } }), 'edges[0].routing.waypoints[0]')
})

it('refuses a reference to nothing, a bad outline, and a position out of bounds', () => {
  bad(c => whole(c.nodes[0]!, { parent: 'n1' }), 'nodes[0].parent')
  bad(c => whole(c.nodes[0]!, { parent: 'n9' }), 'nodes[0].parent')
  bad(c => whole(c.nodes[0]!, { layer: 'l1' }), 'nodes[0].layer')
  bad(c => whole(c.nodes[0]!, { outline: 'circle' }), 'nodes[0].outline')
  bad(c => { c.edges[0]!.to = 'n9' }, 'edges[0].to')
  bad(c => whole(c.edges[0]!, { line: 'wavy' }), 'edges[0].line')
  bad(c => { c.edges[0]!.label = 'x'.repeat(81) }, 'edges[0].label')
  bad(c => { c.edges[0]!.label = 'a\nb' }, 'edges[0].label')
  bad(c => whole(c.nodes[0]!, { layout: { x: '1', y: 0, w: 200, h: 64 } }), 'nodes[0].layout')
  bad(c => whole(c.nodes[0]!, { layout: { x: Infinity, y: 0, w: 200, h: 64 } }), 'nodes[0].layout')
  bad(c => whole(c.nodes[0]!, { layout: { x: 100_001, y: 0, w: 200, h: 64 } }), 'nodes[0].layout')
  bad(c => whole(c.nodes[0]!, { layout: { x: 0, y: 0, w: 0, h: 64 } }), 'nodes[0].layout')
  bad(c => whole(c.nodes[0]!, { layout: { x: 0, y: 0, w: 200, h: 64, depth: 1 } }), 'nodes[0].layout')
})

it('refuses a field the format does not have, wherever it hides, and says only where', () => {
  bad(c => whole(c.nodes[0]!, { notes: 'secret' }), 'nodes[0]: a key that is not part of the format')
  bad(c => whole(c.nodes[0]!, { about: { repository: 'https://x' } }), 'nodes[0]: a key that is not part of the format')
  bad(c => whole(c.nodes[0]!, { opens: 'd2' }), 'nodes[0]: a key that is not part of the format')
  bad(c => whole(c.edges[0]!, { evidence: {} }), 'edges[0]: a key that is not part of the format')
  const marked = valid()
  whole(marked.nodes[0]!, { [`MARKER-5bd2\nfake log line`]: 'x' })
  const result = read(marked)
  expect(result).toEqual({ ok: false, reason: 'nodes[0]: a key that is not part of the format' })
})

it('refuses past a limit', () => {
  bad(c => { c.nodes = [] }, 'nodes')
  bad(c => { c.nodes = Array.from({ length: 201 }, (_, i) => ({ ...c.nodes[0]!, id: `n${i + 1}` })) }, 'nodes')
  bad(c => { c.edges = Array.from({ length: 301 }, (_, i) => ({ ...c.edges[0]!, id: `e${i + 1}` })) }, 'edges')
})

it('never repeats text from the file in its reason, not from a name and not from a key', () => {
  const marker = 'MARKER-9f3a'
  const named = valid()
  named.nodes[0]!.name = `${marker}\u202E`
  const byName = read(named)
  expect(byName.ok).toBe(false)
  if (!byName.ok) expect(byName.reason).not.toContain(marker)
  const keyed = valid()
  whole(keyed, { [`${marker}\nfake log line`]: 1 })
  whole(keyed.nodes[0]!, { [marker]: 1 })
  whole(keyed.nodes[0]!.props, { [marker]: 1 })
  const byKey = read(keyed)
  expect(byKey.ok).toBe(false)
  if (!byKey.ok) {
    expect(byKey.reason).not.toContain(marker)
    expect(byKey.reason).not.toContain('\n')
  }
})

it('refuses a value that is not an object at all', () => {
  for (const value of [null, undefined, 'x', 7, [], true]) expect(read(value).ok).toBe(false)
})
