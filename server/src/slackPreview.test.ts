import { expect, it, vi } from 'vitest'
import type { CardDrawer } from './card/drawer.ts'
import { previewModel } from './card/fixtures.ts'
import { previewPicture } from './slackDrawing.ts'
import { uploadPreview } from './slackPreview.ts'

const previewSvg = (json: string) => previewPicture(json)?.svg
const fakeDrawer = (answer: Buffer | undefined, calls: string[]): CardDrawer => ({ draw: async () => { throw new Error('not for a preview') }, preview: async json => { calls.push(json); return answer ? { png: answer, peakRssBytes: 1 } : undefined } })

it('renders only the entry diagram and escapes block names', () => {
  const json = JSON.stringify({ diagrams: [{ model: previewModel }, { model: { ...previewModel, nodes: [{ id: 'api', type: 'service', name: 'other' }] } }] })
  const svg = previewSvg(json)
  expect(svg).toContain('API &lt;&amp;&gt;')
  expect(svg).toContain('marker-end')
  expect(svg).toContain('Reads</text>')
  expect(svg).toContain('stroke-linecap="round"')
  expect(svg).toContain('class="block"')
  expect(svg).not.toMatch(/secret|private|other/)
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

it('bounds simultaneous previews in flight and releases capacity after an error', async () => {
  const json = JSON.stringify(previewModel)
  let release!: () => void
  const gate = new Promise<void>((setFree) => { release = setFree })
  const slow = fakeDrawer(Buffer.from('png'), [])
  slow.preview = async () => { await gate; return { png: Buffer.from('png'), peakRssBytes: 1 } }
  const busy = Array.from({ length: 2 }, () => uploadPreview(json, async () => { throw new Error('offline') }, { drawer: slow }))
  // Two are in flight: a third is refused at once, without queueing private data.
  expect(await uploadPreview(json, async () => 'FNEW', { drawer: slow })).toBeUndefined()
  release()
  expect((await Promise.allSettled(busy)).map(one => one.status)).toEqual(['rejected', 'rejected'])
  expect(await uploadPreview(json, async () => 'FNEW', { drawer: slow })).toBe('FNEW')
})

it('uploads the picture the drawer drew, through the upload it was given', async () => {
  const calls: string[] = []
  const png = Buffer.from('png')
  const upload = vi.fn(async (_png: Uint8Array) => 'FNEW')
  expect(await uploadPreview(JSON.stringify(previewModel), upload, { drawer: fakeDrawer(png, calls) })).toBe('FNEW')
  expect(calls).toEqual([JSON.stringify(previewModel)])
  expect(upload.mock.calls[0]?.[0]).toBe(png)
})

it('uploads nothing when no preview was drawn', async () => {
  const upload = vi.fn(async (_png: Uint8Array) => 'FNEW')
  expect(await uploadPreview(JSON.stringify(previewModel), upload, { drawer: fakeDrawer(undefined, []) })).toBeUndefined()
  expect(upload).not.toHaveBeenCalled()
})

it('matches fingerprints on reviews created before previews', async () => {
  const { fingerprintOf } = await import('./reviewDocs.ts')
  const json = JSON.stringify({ ...previewModel, title: 'API → DB' })
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))
  expect(fingerprintOf(json)).toBe(Buffer.from(bytes).subarray(0, 16).toString('hex'))
})

it('uses native outlines, group colours and icons without disclosing stored settings', () => {
  const svg = previewSvg(JSON.stringify({
    ...previewModel,
    nodes: [
      { id: 'zone', type: 'group', name: 'West', props: { kind: 'zone' } },
      { ...previewModel.nodes[0], props: { instances: 3456 }, parent: 'zone' },
      { ...previewModel.nodes[1], outline: 'cylinder', props: { replicas: 7890 } },
    ],
    layout: { ...previewModel.layout, zone: { x: -340, y: -60, w: 280, h: 180 }, api: { x: 40, y: 60, w: 200, h: 70 } },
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
  const json = JSON.stringify(previewModel)
  const frame = previewScene(json)!.frame(.3, .2)
  expect(frame).toContain('API &lt;&amp;&gt;')
  expect(frame).not.toMatch(/secret|private/)
  expect(previewScene(json)!.frame(.4, .5)).not.toEqual(frame)
})
