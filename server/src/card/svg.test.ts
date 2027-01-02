import { expect, it } from 'vitest'
import type { PublicNode } from '../../../src/io/publicDiagramFormat.ts'
import { blockColour, CARD_COLOURS, GROUP_COLOURS } from './colours.ts'
import { copyOf, edge, lightTokens, node } from './fixtures.ts'
import { markSvg } from './mark.ts'
import { cardPacks } from './packs.ts'
import { publicDiagramSvg, stockCardSvg } from './svg.ts'

/** Every colour written in an SVG, outside the part `but` cuts out. */
const coloursIn = (svg: string, but: RegExp) => [...svg.replace(but, '').matchAll(/(?:fill|stroke)="(#[0-9a-fA-F]{6})"/g)].map(([, colour]) => colour!.toLowerCase())
const packColours = cardPacks.flatMap((pack) => pack.palette ?? []).map((entry) => entry.colour.toLowerCase())

it('is a 1200 by 630 card with the title, the author, the mark and the drawing', () => {
  const card = publicDiagramSvg(copyOf({}), { author: 'Ada Lovelace', frame: true })
  expect(card.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">')).toBe(true)
  expect(card).toContain('Orders')
  expect(card).toContain('Ada Lovelace')
  expect(card).toContain('sruja.ai')
  expect(card).toContain(markSvg(56, 44, 56))
  expect(card).toContain('clip-path="url(#drawing-area)"')
})

it('is the drawing alone, without the frame, when a page asks for it', () => {
  const page = publicDiagramSvg(copyOf({}), { author: 'Ada Lovelace', frame: false })
  expect(page).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+" viewBox="/)
  expect(page).not.toContain('Ada Lovelace')
  expect(page).not.toContain('sruja.ai')
  expect(page).not.toContain(markSvg(56, 44, 56))
  expect(page).toContain('Orders API')
})

it('is the frame alone, with the title, as the stock card', () => {
  const card = stockCardSvg('Settlement service', 'Ada')
  expect(card.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">')).toBe(true)
  expect(card).toContain('Settlement service')
  expect(card).toContain('Ada')
  expect(card).toContain(markSvg(56, 44, 56))
  expect(card).not.toContain('class="block"')
})

it('names every block that has room, and only those', () => {
  const svg = publicDiagramSvg(copyOf({ nodes: [
    node('n1', 'service', 'Orders API', 0, 0, 200, 80), node('n2', 'service', 'Payments', 300, 0, 200, 80), node('n3', 'service', 'Tiny', 600, 0, 1, 1),
  ] }), { author: '', frame: true })
  expect(svg).toContain('>Orders API<')
  expect(svg).toContain('>Payments<')
  expect(svg).not.toContain('Tiny')
})

it('wraps a name over lines that fit the box, and cuts the last with an ellipsis', () => {
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', 'A name far too long for a box this size', 0, 0, 90, 40)] }), { author: '', frame: true })
  const name = /<text class="block-name"[^>]*>(.*?)<\/text>/.exec(svg)?.[1]
  expect(name).toMatch(/…<\/tspan>$/)
  expect(svg).toContain('<clipPath id="clip-n1"><rect ')
})

it('never writes an empty text, and leaves out a name it cannot draw on the PNG card while keeping Unicode inline', () => {
  const card = publicDiagramSvg(copyOf({ title: 'सेवा', nodes: [node('n1', 'service', '订单 🎉', 0, 0, 200, 80)] }), { author: 'خدمة', frame: true })
  expect(card).not.toMatch(/<text[^>]*>\s*<\/text>/)
  expect(card).not.toContain('订单')
  expect(card).toContain('class="block"')
  expect(card).toContain('sruja.ai')

  const inline = publicDiagramSvg(copyOf({
    title: 'सेवा',
    nodes: [node('n1', 'service', '订单', 0, 0, 200, 80), node('n2', 'service', 'सेवा', 260, 0, 200, 80)],
    edges: [edge('e1', 'n1', 'n2', { label: 'Pay order' })],
  }), { author: 'خدمة', frame: false })
  expect(inline).toContain('订单')
  expect(inline).toContain('सेवा')
  expect(inline).toContain('Pay order')
})

it('uses dark ink for group labels for readable contrast while keeping group outline colours', () => {
  const group: PublicNode = { ...node('n1', 'group', 'Zone A', 0, 0, 300, 160), props: { kind: 'zone' } }
  const svg = publicDiagramSvg(copyOf({ nodes: [group] }), { author: '', frame: false })
  expect(svg).toContain(`stroke="${GROUP_COLOURS.zone}"`)
  expect(svg).toContain(`<text class="group-name"`)
  expect(svg).toContain(`fill="${CARD_COLOURS.ink}"`)
  expect(svg).not.toMatch(/class="group-name"[^>]*fill="#2f9e6e"/)
})

it('expands inline viewBox to include meaningful nearby waypoints while ignoring extreme outliers', () => {
  const nodes = [node('n1', 'service', 'A', 0, 0, 100, 60), node('n2', 'service', 'B', 300, 0, 100, 60)]
  const nearby = publicDiagramSvg(copyOf({ nodes, edges: [edge('e1', 'n1', 'n2', { routing: { waypoints: [{ x: 200, y: 260 }] } })] }), { author: '', frame: false })
  const nearbyView = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(nearby)!.slice(1).map(Number) as [number, number, number, number]
  expect(nearbyView[1] + nearbyView[3]).toBeGreaterThan(260)

  const extreme = publicDiagramSvg(copyOf({ nodes, edges: [edge('e1', 'n1', 'n2', { routing: { waypoints: [{ x: 100000, y: -100000 }] } })] }), { author: '', frame: false })
  const extremeView = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(extreme)!.slice(1).map(Number) as [number, number, number, number]
  expect(extremeView[2]).toBeLessThan(2000)
  expect(extremeView[3]).toBeLessThan(2000)

  const labelledOutlier = publicDiagramSvg(copyOf({
    nodes,
    edges: [edge('e1', 'n1', 'n2', { label: 'Far detour', props: { interaction: 'sends' }, routing: { waypoints: [{ x: 100000, y: 100000 }] } })],
  }), { author: '', frame: false })
  const labelledView = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(labelledOutlier)!.slice(1).map(Number) as [number, number, number, number]
  expect(labelledView[2]).toBeLessThan(2000)
  expect(labelledView[3]).toBeLessThan(2000)
})

it('wraps long inline edge labels inside viewBox, paints labels after blocks, and keeps tight arrowheads clear', () => {
  // (a) 80-char label on stacked 100x60 blocks stays completely inside viewBox.
  const stacked = copyOf({
    nodes: [node('n1', 'service', 'A', 0, 0, 100, 60), node('n2', 'service', 'B', 0, 200, 100, 60)],
    edges: [edge('e1', 'n1', 'n2', { label: 'Sends the confirmed order to the fulfilment warehouse queue for picking stock' })],
  })
  const stackedSvg = publicDiagramSvg(stacked, { author: '', frame: false })
  const [vx, vy, vw, vh] = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(stackedSvg)!.slice(1).map(Number) as [number, number, number, number]
  const bg = /<rect class="edge-label-bg" x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(stackedSvg)!.slice(1).map(Number) as [number, number, number, number]
  expect(bg[0]).toBeGreaterThanOrEqual(vx)
  expect(bg[1]).toBeGreaterThanOrEqual(vy)
  expect(bg[0] + bg[2]).toBeLessThanOrEqual(vx + vw)
  expect(bg[1] + bg[3]).toBeLessThanOrEqual(vy + vh)
  const wrappedText = [...stackedSvg.matchAll(/<tspan[^>]*>([^<]+)<\/tspan>/g)].map((m) => m[1]).join(' ')
  expect(wrappedText).toContain('picking stock')

  // (b) "Pay order" on a 200 px grid paints AFTER blocks and above the line so blocks never cover it.
  const grid = copyOf({
    nodes: [
      node('n1', 'service', 'Orders', 0, 0, 160, 80),
      node('n2', 'service', 'Payments', 200, 0, 160, 80),
      node('n3', 'queue', 'Events', 400, 0, 160, 80),
    ],
    edges: [
      edge('e1', 'n1', 'n2', { label: 'Pay order' }),
      edge('e2', 'n2', 'n3', { props: { interaction: 'sends' } }),
    ],
  })
  const gridSvg = publicDiagramSvg(grid, { author: '', frame: false })
  const lastBlockIndex = gridSvg.lastIndexOf('class="block"')
  const firstLabelIndex = gridSvg.indexOf('class="edge-label-bg"')
  expect(firstLabelIndex).toBeGreaterThan(lastBlockIndex)

  // (c) Unlabelled interaction: 'sends' on a tight 40 px gap offsets its pill clear of the connector & arrowhead at y=40.
  const bgs = [...gridSvg.matchAll(/<rect class="edge-label-bg" x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) =>
    m.slice(1).map(Number) as [number, number, number, number],
  )
  expect(bgs).toHaveLength(2)
  for (const [, by, , bh] of bgs) {
    // Connector runs at y=40 (arrowhead spans y=37..43); label box sits strictly above y=37.
    expect(by + bh).toBeLessThan(37)
  }
})

it('writes markup as text', () => {
  const svg = publicDiagramSvg(copyOf({ title: '<b>&"Quoted"</b>' }), { author: '<script>x</script>', frame: true })
  expect(svg).not.toContain('<b>')
  expect(svg).toContain('&lt;b&gt;&amp;&quot;Quoted&quot;&lt;/b&gt;')
  expect(svg).toContain('&lt;script&gt;x&lt;/script&gt;')
})

it('draws a connection straight between its blocks', () => {
  const nodes = [node('n1', 'service', 'A', 0, 0, 100, 60), node('n2', 'database', 'B', 400, 300, 100, 60)]
  const svg = publicDiagramSvg(copyOf({ nodes, edges: [edge('e1', 'n1', 'n2')] }), { author: '', frame: false })
  const points = /<polyline class="connection" points="([^"]+)"/.exec(svg)![1]!.split(' ').map((point) => point.split(',').map(Number))
  expect(points).toHaveLength(2)
  // From the border of A toward B, to the base of the arrowhead whose tip is on the border of B.
  expect(points[0]).toEqual([90, 60])
  expect(points[1]![0]).toBeCloseTo(403.6, 1)
  expect(points[1]![1]).toBeCloseTo(295.2, 1)
  expect(svg).toContain('<polygon class="arrowhead" ')
  expect(svg).not.toContain('stroke-dasharray')
})

it('draws a connection through the author\'s points, dashed when no one waits', () => {
  const nodes = [node('n1', 'service', 'A', 0, 0, 100, 60), node('n2', 'database', 'B', 400, 300, 100, 60)]
  const svg = publicDiagramSvg(copyOf({ nodes, edges: [edge('e1', 'n1', 'n2', { props: { interaction: 'sends' }, routing: { waypoints: [{ x: 50, y: 400 }, { x: 450, y: -100 }] } })] }), { author: '', frame: false })
  const points = /<polyline class="connection" points="([^"]+)"/.exec(svg)![1]!.split(' ').map((point) => point.split(',').map(Number))
  expect(points).toHaveLength(4)
  expect(points[1]).toEqual([50, 400])
  expect(points[2]).toEqual([450, -100])
  expect(svg).toContain('stroke-dasharray="5 5"')
})

it('draws a connection from the side its author chose', () => {
  const nodes = [node('n1', 'service', 'A', 0, 0, 100, 60), node('n2', 'service', 'B', 300, 0, 100, 60)]
  const svg = publicDiagramSvg(copyOf({ nodes, edges: [edge('e1', 'n1', 'n2', { routing: { from: { side: 'right', offset: 0.25 }, to: { side: 'left' } } })] }), { author: '', frame: false })
  const points = /<polyline class="connection" points="([^"]+)"/.exec(svg)![1]!.split(' ').map((point) => point.split(',').map(Number))
  expect(points[0]).toEqual([100, 15])
  // The tip is at the middle of B's left side; the line stops at the base of its arrowhead.
  expect(points[1]![0]).toBeCloseTo(292.02, 1)
  expect(points[1]![1]).toBeCloseTo(29.4, 1)
})

it('is fitted to the blocks however far a connection is routed', () => {
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', 'A', 0, 0, 100, 60), node('n2', 'service', 'B', 300, 0, 100, 60)], edges: [edge('e1', 'n1', 'n2', { routing: { waypoints: [{ x: 100000, y: -100000 }] } })] }), { author: '', frame: true })
  expect(svg).toContain('viewBox="0 0 1200 630"')
  expect(svg).toContain('>A<')
  expect(svg).toContain('>B<')
  const polylines = [...svg.matchAll(/<polyline class="connection" points="([^"]+)"/g)]
  expect(polylines.length).toBeGreaterThanOrEqual(2)
  for (const [, points] of polylines) {
    for (const pair of points!.split(' ')) {
      const [x, y] = pair.split(',').map(Number) as [number, number]
      expect(x).toBeGreaterThanOrEqual(38)
      expect(x).toBeLessThanOrEqual(1162)
      expect(y).toBeGreaterThanOrEqual(148)
      expect(y).toBeLessThanOrEqual(564)
    }
  }
})

it('preserves dash offset when an async connection re-enters the drawing area', () => {
  const svg = publicDiagramSvg(copyOf({
    nodes: [node('n1', 'service', 'A', 0, 0, 100, 60), node('n2', 'service', 'B', 300, 0, 100, 60)],
    edges: [edge('e1', 'n1', 'n2', { props: { interaction: 'sends' }, routing: { waypoints: [{ x: 100000, y: -100000 }] } })],
  }), { author: '', frame: true })
  const polylines = [...svg.matchAll(/<polyline class="connection"[^>]*>/g)].map((m) => m[0])
  expect(polylines.length).toBe(2)
  expect(polylines[0]).toContain('stroke-dasharray="5 5"')
  expect(polylines[1]).toContain('stroke-dasharray="5 5"')
  expect(polylines[1]).toContain('stroke-dashoffset="')
})

it('clamps clipPath dimensions to zero for blocks smaller than 2 px', () => {
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', 'Tiny', 0, 0, 1, 1), node('n2', 'service', 'Wide', 100, 0, 200, 80)] }), { author: '', frame: true })
  expect(svg).toContain('<clipPath id="clip-n1"><rect x="')
  const match = /<clipPath id="clip-n1"><rect [^>]*width="([-\d.]+)" height="([-\d.]+)"/.exec(svg)!
  expect(Number(match[1])).toBe(0)
  expect(Number(match[2])).toBe(0)
})

it('shrinks a wide diagram into the drawing area, and says how small', () => {
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', 'Left', 0, 0, 100, 60), node('n2', 'service', 'Right', 5000, 0, 100, 60)] }), { author: '', frame: true })
  const left = /<rect class="block" x="([\d.]+)"/.exec(svg)![1]!
  const right = [...svg.matchAll(/<rect class="block" x="([\d.]+)"/g)].at(-1)![1]!
  expect(Number(left)).toBeGreaterThanOrEqual(40)
  expect(Number(right)).toBeLessThanOrEqual(1160)
  expect(Number(right) - Number(left)).toBeGreaterThan(1000)
})

it('names small blocks in a wide diagram, with room that shrinks with the drawing', () => {
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', 'Orders API', 0, 0, 165, 52), node('n2', 'database', 'Ledger', 2900, 0, 165, 52)] }), { author: '', frame: true })
  expect(svg).toContain('>Orders API<')
  expect(svg).toContain('>Ledger<')
})

it('cuts a name that cannot fit at the end of a word, and a single long word where it stops fitting', () => {
  const far = node('n2', 'database', 'Ledger', 2900, 0, 165, 52)
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', 'Public load balancer', 0, 0, 165, 52), far] }), { author: '', frame: true })
  expect(svg).toContain('>Public…<')
  expect(svg).not.toContain('Public loa')
  const word = publicDiagramSvg(copyOf({ nodes: [{ ...node('n1', 'service', 'Internationalization', 0, 0, 165, 52) }, far] }), { author: '', frame: true })
  expect(word).not.toContain('>Internationalization<')
  expect(word).toMatch(/…<\/tspan>/)
})

it('leaves a group name whole where it fits, with room that shrinks with the drawing', () => {
  const group = { ...node('n1', 'group', 'Storefront', 0, 0, 165, 52), props: { kind: 'zone' } }
  const svg = publicDiagramSvg(copyOf({ nodes: [group, { ...node('n2', 'service', 'Web', 20, 10, 100, 30), parent: 'n1' }, node('n3', 'database', 'Ledger', 2900, 0, 165, 52)] }), { author: '', frame: true })
  expect(svg).toContain('>Storefront</text>')
})

it('draws an arrowhead the same size however small the drawing is shrunk', () => {
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', 'A', 0, 0, 165, 52), node('n2', 'database', 'B', 2900, 0, 165, 52)], edges: [edge('e1', 'n1', 'n2')] }), { author: '', frame: true })
  const [tip, one, two] = /<polygon class="arrowhead" points="([^"]+)"/.exec(svg)![1]!.split(' ').map((point) => point.split(',').map(Number)) as [number[], number[], number[]]
  const base: [number, number] = [(one[0]! + two[0]!) / 2, (one[1]! + two[1]!) / 2]
  expect(Math.hypot(tip[0]! - base[0], tip[1]! - base[1])).toBeCloseTo(8, 1)
  expect(Math.hypot(one[0]! - two[0]!, one[1]! - two[1]!)).toBeCloseTo(6, 1)
})

it('leaves a name whole, with no ellipsis, where it already fits', () => {
  const card = publicDiagramSvg(copyOf({ nodes: [node('n1', 'group', 'Platform', 0, 0, 400, 200), { ...node('n2', 'service', 'Inside', 40, 40, 200, 80), parent: 'n1' }] }), { author: 'Ada Lovelace', frame: true })
  expect(card).toContain('>Platform</text>')
  expect(card).toContain('>Ada Lovelace</text>')
  expect(card).toContain('>Orders<')
  const page = publicDiagramSvg(copyOf({ nodes: [node('n1', 'group', 'Platform', 0, 0, 400, 200)] }), { author: '', frame: false })
  expect(page).toContain('>Platform</text>')
})

it('outlines a group in the colour of its kind and places what is inside it by the group', () => {
  const group: PublicNode = { ...node('n1', 'group', 'Platform', 0, 0, 400, 200), props: { kind: 'zone' } }
  const svg = publicDiagramSvg(copyOf({ nodes: [group, { ...node('n2', 'service', 'Inside', 50, 60, 120, 60), parent: 'n1' }] }), { author: '', frame: false })
  expect(svg).toContain(`stroke="${GROUP_COLOURS.zone}"`)
  const inside = /<rect class="block" x="([\d.]+)" y="([\d.]+)"/.exec(svg)!
  expect(Number(inside[1])).toBe(50)
  expect(Number(inside[2])).toBe(60)
})

it('bands a layer across the whole drawing, named where the canvas names it', () => {
  const svg = publicDiagramSvg(copyOf({ layers: [{ id: 'l1', name: 'Ingest', order: 0, orientation: 'row' }], nodes: [{ ...node('n1', 'service', 'A', 0, 0, 100, 60), layer: 'l1' }, node('n2', 'service', 'B', 0, 400, 100, 60)] }), { author: '', frame: false })
  expect(svg).toContain('>INGEST<')
  expect(svg).toContain('stroke-dasharray="6 5"')
})

it('scopes clipPath IDs for frame: false inline drawings so multiple drawings cannot collide', () => {
  const diagram = copyOf({ nodes: [node('n1', 'service', 'A name far too long for a box this size', 0, 0, 90, 40)] })
  const first = publicDiagramSvg(diagram, { author: '', frame: false })
  const second = publicDiagramSvg(diagram, { author: '', frame: false })
  const idOf = (svg: string) => /<clipPath id="([^"]+)">/.exec(svg)?.[1]
  const refOf = (svg: string) => /clip-path="url\(#([^"]+)\)"/.exec(svg)?.[1]
  expect(idOf(first)).toBeTruthy()
  expect(idOf(second)).toBeTruthy()
  expect(idOf(first)).not.toBe(idOf(second))
  expect(refOf(first)).toBe(idOf(first))
  expect(refOf(second)).toBe(idOf(second))

  const explicit = publicDiagramSvg(diagram, { author: '', frame: false, clipPrefix: 'pub-abc<123>' })
  expect(idOf(explicit)).toBe('clip-pub-abc123-n1')
  expect(refOf(explicit)).toBe('clip-pub-abc123-n1')
})

it('uses only the tokens\' colours, the packs\' colours and the mark\'s own', () => {
  const tokens = Object.values(lightTokens())
  const svg = publicDiagramSvg(copyOf({ layers: [{ id: 'l1', name: 'Ingest', order: 0, orientation: 'column' }], nodes: [{ ...node('n1', 'service', 'A', 0, 0, 100, 60), layer: 'l1' }, { ...node('n2', 'group', 'G', 200, 0, 300, 200), props: { kind: 'network' } }], edges: [edge('e1', 'n1', 'n2', { props: { interaction: 'sends' } })] }), { author: 'X', frame: true })
  const mark = /<svg x="56" y="44"[\s\S]*?<\/svg>/.exec(svg)![0]!
  for (const colour of coloursIn(svg, new RegExp(mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))) {
    expect(tokens.includes(colour) || packColours.includes(colour), colour).toBe(true)
  }
  expect(packColours).toContain(blockColour(cardPacks, 'service').toLowerCase())
})
