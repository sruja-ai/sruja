import { expect, it } from 'vitest'
import { previewPng, previewSvg } from './slackPreview.ts'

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
