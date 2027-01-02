import { expect, it } from 'vitest'
import { previewPng, previewSvg, uploadPreview } from './slackPreview.ts'

const model = {
  version: 1,
  nodes: [{ id: 'api', name: 'API <&>', notes: 'secret' }, { id: 'db', name: 'Store' }, { type: 'note', name: 'private' }],
  layout: { api: { x: -300, y: 0, w: 200, h: 70 }, db: { x: 30, y: 0, w: 200, h: 70 } },
  edges: [{ from: 'api', to: 'db', label: 'secret' }],
}

it('renders only the entry diagram and escapes block names', () => {
  const json = JSON.stringify({ diagrams: [{ model }, { model: { ...model, nodes: [{ id: 'api', name: 'other' }] } }] })
  const svg = previewSvg(json)
  expect(svg).toContain('API &lt;&amp;&gt;')
  expect(svg).toContain('marker-end')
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
  const db = { id: 'db', name: 'Patient DB', parent: 'z' }
  const web = { id: 'web', name: 'Public web' }
  const render = (nodes: object[]) => previewSvg(JSON.stringify({
    version: 1, nodes, edges: [{ from: 'web', to: 'db' }],
    layout: {
      z: { x: 1000, y: 0, w: 400, h: 300 }, c: { x: 20, y: 40, w: 300, h: 200 },
      db: { x: 40, y: 60, w: 200, h: 64 }, web: { x: 0, y: 0, w: 200, h: 64 },
    },
  }))
  expect(render([zone, db, web])).toContain('<rect x="1040" y="60"')
  expect(render([zone, cluster, { ...db, parent: 'c' }, web])).toContain('<rect x="1060" y="100"')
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
