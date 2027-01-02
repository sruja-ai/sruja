import { expect, it } from 'vitest'
import { previewPicture } from './slackDrawing.ts'
import { previewPng, uploadPreview } from './slackPreview.ts'

const previewSvg = (json: string) => previewPicture(json)?.svg

const model = {
  version: 1,
  nodes: [{ id: 'api', type: 'service', name: 'API <&>', notes: 'secret' }, { id: 'db', type: 'database', name: 'Store' }, { type: 'note', name: 'private' }],
  layout: { api: { x: -300, y: 0, w: 200, h: 70 }, db: { x: 30, y: 0, w: 200, h: 70 } },
  edges: [{ from: 'api', to: 'db', label: 'Reads' }],
}

it('renders only the entry diagram and escapes block names', () => {
  const json = JSON.stringify({ diagrams: [{ model }, { model: { ...model, nodes: [{ id: 'api', type: 'service', name: 'other' }] } }] })
  const svg = previewSvg(json)
  expect(svg).toContain('API &lt;&amp;&gt;')
  expect(svg).toContain('marker-end')
  expect(svg).toContain('Reads</text>')
  expect(svg).toContain('stroke-linecap="round"')
  expect(svg).toContain('class="block"')
  expect(svg).not.toMatch(/secret|private|other/)
  const png = previewPng(json)!
  expect(png.readUInt32BE(16)).toBeLessThanOrEqual(1440)
  expect(png.readUInt32BE(20)).toBeLessThanOrEqual(1080)
})

it('omits unrenderable and oversized previews', () => {
  for (const bad of [{ nodes: [] }, { layout: {} }, { nodes: Array(101).fill({}) },
    { layout: { ...model.layout, api: { ...model.layout.api, x: -50000 } } }]) {
    expect(previewPng(JSON.stringify({ ...model, ...bad }))).toBeUndefined()
  }
})

it('places children relative to all enclosing groups and declines broken hierarchies', () => {
  const zone = { id: 'z', type: 'group', name: 'Zone B' }
  const cluster = { id: 'c', type: 'group', name: 'Cluster', parent: 'z' }
  const db = { id: 'db', type: 'database', name: 'Patient DB', parent: 'z' }
  const web = { id: 'web', type: 'client', name: 'Public web' }
  const render = (nodes: object[]) => previewSvg(JSON.stringify({
    version: 1, nodes, edges: [{ from: 'web', to: 'db' }],
    layout: {
      z: { x: 1000, y: 0, w: 400, h: 300 }, c: { x: 20, y: 40, w: 300, h: 200 },
      db: { x: 40, y: 60, w: 200, h: 64 }, web: { x: 0, y: 0, w: 200, h: 64 },
    },
  }))
  expect(render([zone, db, web])).toContain('<rect class="block" x="1040" y="60"')
  expect(render([zone, cluster, { ...db, parent: 'c' }, web])).toContain('<rect class="block" x="1060" y="100"')
  expect(render([db, web])).toBeUndefined()
  expect(render([{ ...zone, parent: 'c' }, cluster, db, web])).toBeUndefined()
  expect(render([web, { ...db, parent: 'web' }])).toBeUndefined()
})

it('bounds simultaneous renders and uploads and releases capacity after an error', async () => {
  const json = JSON.stringify(model)
  const offline = async () => { throw new Error('offline') }
  const busy = Array.from({ length: 2 }, () => uploadPreview(json, offline))
  const upload = async () => 'FNEW'
  expect(await uploadPreview(json, upload)).toBeUndefined()
  expect((await Promise.allSettled(busy)).map(one => one.status)).toEqual(['rejected', 'rejected'])
  expect(await uploadPreview(json, upload)).toBe('FNEW')
})

it('matches fingerprints on reviews created before previews', async () => {
  const { fingerprintOf } = await import('./reviewDocs.ts')
  const json = JSON.stringify({ ...model, title: 'API → DB' })
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))
  expect(fingerprintOf(json)).toBe(Buffer.from(bytes).subarray(0, 16).toString('hex'))
})

it('uses native outlines, group colours and icons without disclosing stored settings', () => {
  const svg = previewSvg(JSON.stringify({
    ...model,
    nodes: [
      { id: 'zone', type: 'group', name: 'West', props: { kind: 'zone' } },
      { ...model.nodes[0], props: { instances: 3456 }, parent: 'zone' },
      { ...model.nodes[1], outline: 'cylinder', props: { replicas: 7890 } },
    ],
    layout: { ...model.layout, zone: { x: -340, y: -60, w: 280, h: 180 }, api: { x: 40, y: 60, w: 200, h: 70 } },
    edges: [{ id: 'read', from: 'api', to: 'db', label: 'A < B & C', props: { token: 'secret' } }],
  }))
  expect(svg).toContain('<path class="block"')
  expect(svg).toContain('fill="#2f9e6e"')
  expect(svg).toContain('viewBox="0 0 24 24"')
  expect(svg).toContain('A &lt; B &amp; C')
  expect(svg).not.toMatch(/3456|7890|secret/)
})

it('animates only named entry blocks, with bounded frames and escaped captions', async () => {
  const { previewScene } = await import('./slackDrawing.ts')
  const { previewGif } = await import('./slackPreview.ts')
  const json = JSON.stringify(model)
  const frame = previewScene(json)!.frame(.3, .2)
  expect(frame).toContain('API &lt;&amp;&gt;')
  expect(frame).not.toMatch(/secret|private/)
  expect(previewScene(json)!.frame(.4, .5)).not.toEqual(frame)
  const bytes = Buffer.from((await previewGif(json))!)
  expect(bytes.toString('ascii', 0, 6)).toBe('GIF89a')
  expect(bytes.readUInt16LE(6)).toBe(640)
  expect(bytes.readUInt16LE(8)).toBe(360)
  expect(bytes.at(-1)).toBe(59)
  expect(await previewGif(JSON.stringify({ ...model, edges: [{ from: 'api', to: 'api' }] }))).toBeUndefined()
})
