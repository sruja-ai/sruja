import { expect, it } from 'vitest'
import { createRegistry, packsFor } from '../packs/registry.ts'
import { model, node } from '../testing/fixtures.ts'
import { bundleText } from './importExport.ts'
import { parseDrawing } from './parseDrawing.ts'
import { svgOf } from './exports.ts'
import type { ExportColours } from './exports.ts'

const registry = createRegistry([])
const ledger = { type: 'ledger', label: 'Ledger', colour: '#0e9f8a', category: 'Data', extends: 'database' }
const drawing = model([{ ...node('ledger', 'ledger'), name: 'Ledger' }])
const colours: ExportColours = {
  canvas: '#f5f6f8', panel: '#fff', ink: '#15181e', inkSoft: '#667085', linkWords: '#3b4250',
  line: '#d2d7e0', link: '#848d9c', accent: '#4f6bed', accentSoft: '#edf1fe', font: 'sans-serif',
  groups: { region: '#0d8096', zone: '#2f9e6e', cluster: '#117a8b', project: '#4f6bed', network: '#7a5af8', team: '#8a5200', generic: '#64748b' },
}
const svg = (opened: typeof drawing) => svgOf(opened, packsFor(opened, registry), { look: 'light', scale: 1 }, colours)

it('keeps the file and SVG of a custom card byte for byte', async () => {
  const opened = await parseDrawing(JSON.stringify({ ...drawing, blocks: [ledger] }), registry)
  if (!opened.ok) throw new Error(opened.errors.join('\n'))
  expect(bundleText([{ id: 'drawing', name: 'Drawing', model: opened.model, savedAt: 0, systemId: 'system', parent: null, viewport: { x: 0, y: 0, zoom: 1 } }])).toMatchInlineSnapshot(`
    "{
      "version": 1,
      "nodes": [
        {
          "id": "ledger",
          "type": "ledger",
          "name": "Ledger",
          "props": {}
        }
      ],
      "edges": [],
      "layout": {
        "ledger": {
          "x": 0,
          "y": 0,
          "w": 200,
          "h": 64
        }
      },
      "dismissed": [],
      "packs": [
        {
          "id": "core",
          "version": "1.0.0"
        }
      ],
      "blocks": [
        {
          "type": "ledger",
          "label": "Ledger",
          "colour": "#0e9f8a",
          "category": "Data",
          "extends": "database"
        }
      ]
    }
    "
  `)
  expect(svg(opened.model)).toMatchInlineSnapshot(`
    "<svg xmlns="http://www.w3.org/2000/svg" viewBox="-48 -48 296 160" width="296" height="160" font-family="sans-serif">
    <defs><marker id="arrow" viewBox="-10 -10 20 20" refX="0" refY="0" markerWidth="16" markerHeight="16" markerUnits="strokeWidth" orient="auto-start-reverse"><path d="M-9 -5L0 0L-9 5Z" fill="#848d9c" stroke="#848d9c" stroke-width="1" stroke-linejoin="round"/></marker></defs>
    <rect class="background" x="-48" y="-48" width="296" height="160" fill="#f5f6f8"/>
    <g>
    </g>
    <g><rect class="block" x="0" y="0" width="200" height="64" rx="10" fill="#fff" stroke="#d2d7e0" stroke-width="1"/><rect x="12" y="16" width="32" height="32" rx="8" fill="#0e9f8a" fill-opacity="0.13"/><g transform="translate(19 23)"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0e9f8a" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg></g><text x="54" font-size="13" font-weight="600" fill="#15181e"><tspan x="54" y="24">Ledger</tspan></text><text x="54" font-size="11.5" font-weight="500" fill="#667085"><tspan x="54" y="41">1 replica · no backups</tspan></text></g>
    </svg>
    "
  `)
})

it.each(['card', 'cylinder', 'hexagon', 'pill', 'document', 'octagon', { future: true }, null, 7, false, ['future']])(
  'saves and reopens a custom shape of %j',
  async (shape) => {
    const opened = await parseDrawing(JSON.stringify({ ...drawing, blocks: [ledger], blockShapes: { ledger: shape } }), registry)
    expect(opened).toMatchObject({ ok: true })
    if (!opened.ok) throw new Error(opened.errors.join('\n'))
    const encoded = bundleText([{ id: 'drawing', name: 'Drawing', model: opened.model, savedAt: 0, systemId: 'system', parent: null, viewport: { x: 0, y: 0, zoom: 1 } }])
    const reopened = await parseDrawing(encoded, registry)
    expect(reopened).toEqual(opened)
    expect(opened.model.blocks).toEqual([ledger])
    expect(opened.model.blockShapes).toEqual(shape === 'card' ? undefined : { ledger: shape })
    const unknown = !['card', 'cylinder', 'hexagon', 'pill', 'document'].some((known) => known === shape)
    expect(opened.warnings).toEqual(unknown ? [expect.stringContaining('blockShapes.ledger')] : [])
    expect(svg(opened.model)).toContain(shape === 'card' || unknown ? '<rect class="block"' : '<path class="block"')
  },
)

it('drops orphaned shapes, keeps own type ids and warns once for each unknown entry', async () => {
  const blocks = [ledger, { ...ledger, type: '__proto__' }, { ...ledger, type: 'constructor' }]
  const blockShapes = { ledger: false, ['__proto__']: 'pill', constructor: null, gone: 'future' }
  const opened = await parseDrawing(JSON.stringify({ ...drawing, blocks, blockShapes }), registry)
  expect(opened).toMatchObject({ ok: true, warnings: [
    expect.stringContaining('blockShapes.ledger'),
    expect.stringContaining('blockShapes.constructor'),
  ] })
  if (!opened.ok) throw new Error(opened.errors.join('\n'))
  expect(Object.entries(opened.model.blockShapes ?? {})).toEqual([
    ['ledger', false], ['__proto__', 'pill'], ['constructor', null],
  ])
})

it.each(['__proto__', 'constructor'])('renders a custom outline for the own type id %s', async (type) => {
  const opened = await parseDrawing(JSON.stringify({
    ...drawing, nodes: [{ ...drawing.nodes[0], type }], blocks: [{ ...ledger, type }], blockShapes: { [type]: 'pill' },
  }), registry)
  if (!opened.ok) throw new Error(opened.errors.join('\n'))
  expect(svg(opened.model)).toContain('<path class="block"')
  expect(svg(opened.model)).toContain('1 replica · no backups')
})

it('warns and drops a malformed map while refusing a shape inside a diagram type', async () => {
  const opened = await parseDrawing(JSON.stringify({ ...drawing, blocks: [ledger], blockShapes: [] }), registry)
  expect(opened).toMatchObject({ ok: true, warnings: ['blockShapes: is not an object, so it is left out'] })
  expect(opened.ok && opened.model.blockShapes).toBeUndefined()
  expect(await parseDrawing(JSON.stringify({ ...drawing, blocks: [{ ...ledger, shape: 'pill' }] }), registry))
    .toMatchObject({ ok: false, errors: [expect.stringContaining('shape')] })
})

it('opens and keeps an unknown shape that is nested very deep', async () => {
  const deep = '['.repeat(5000) + ']'.repeat(5000)
  const text = JSON.stringify({ ...drawing, blocks: [ledger], blockShapes: { ledger: 'DEEP' } }).replace('"DEEP"', deep)
  const opened = await parseDrawing(text, registry)
  if (!opened.ok) throw new Error(opened.errors.join('\n'))
  expect(JSON.stringify(opened.model.blockShapes)).toBe(`{"ledger":${deep}}`)
  expect(svg(opened.model)).toContain('<rect class="block"')
})

it('puts the mark of a card that opens another diagram where it was before shapes', () => {
  const inside = { ...drawing, nodes: [{ ...node('api', 'service'), opens: 'other' }], layout: { api: { x: 99.025, y: 0, w: 157, h: 64 } } }
  // 99.025 + 157 - 1 and 99.025 + (157 - 1) round to different hundredths.
  expect(svg(inside)).toContain('<g class="opens" transform="translate(255.02 ')
})

it.each(['cylinder', 'hexagon', 'pill', 'document'])('scales the outline of a %s with the picture, as a card border does, and not the lines of its key', (shape) => {
  const shaped = { ...drawing, blocks: [ledger], blockShapes: { ledger: shape } }
  const packs = packsFor(shaped, registry)
  expect(svgOf(shaped, packs, { look: 'light', scale: 2 }, colours)).not.toContain('vector-effect')
  const [picture, key] = svgOf(shaped, packs, { look: 'light', scale: 2, legend: true }, colours).split('class="legend-block"')
  expect(picture).not.toContain('vector-effect')
  expect(key).toContain('vector-effect')
})
