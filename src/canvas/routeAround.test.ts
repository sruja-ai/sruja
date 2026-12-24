import { describe, expect, it } from 'vitest'
import { svgOf } from '../io/exports.ts'
import { ordersBundle } from '../io/example.ts'
import { shapeBoxOf } from '../model/blockText.ts'
import { wordsOf } from '../model/connections.ts'
import { systemFromOutline } from '../model/fromOutline.ts'
import { kindOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import { lineOf } from '../model/lines.ts'
import { tidyDiagram } from '../model/tidy.ts'
import type { LineStyle, Model } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { manifest as aws } from '../packs/aws/manifest.ts'
import { manifest as azure } from '../packs/azure/manifest.ts'
import { manifest as components } from '../packs/componentDesign/manifest.ts'
import { core } from '../packs/core/manifest.ts'
import { manifest as dataLake } from '../packs/gcpDataLake/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { examplesOf } from '../packs/resolve.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { LINK_GAP, routeLinks, routesOf } from './routing.ts'
import type { Link, Route, Shape } from './routing.ts'

const packs = [core, aws, azure, components, dataLake, healthcare]

/** A block 200 wide and 64 tall, with its top-left corner where given. */
const shape = (id: string, x = 0, y = 0, w = 200, h = 64): Shape => ({ id, x, y, w, h })
const link = (id: string, from: string, to: string, line: LineStyle = 'smooth', label = ''): Link => ({ id, from, to, label, line })
const pointsOf = (shapes: Shape[], links: Link[], id = links[0]!.id) => routeLinks(shapes, links).get(id)!.points

const piecesOf = (route: Route) => route.points.slice(1).map((to, at) => ({ from: route.points[at]!, to }))
const overlaps = (one: Rect, other: Rect) => one.x < other.x + other.w && other.x < one.x + one.w && one.y < other.y + other.h && other.y < one.y + one.h

/** True when any straight piece of a line goes through the inside of a box, found by cutting the piece down to the part between the box's edges. */
function runsThrough(route: Route, box: Rect): boolean {
  return piecesOf(route).some(({ from, to }) => {
    let [enter, leave] = [0, 1]
    for (const [start, end, low, high] of [[from.x, to.x, box.x, box.x + box.w], [from.y, to.y, box.y, box.y + box.h]] as const) {
      if (start === end) {
        if (start <= low || start >= high) return false
        continue
      }
      const cuts = [(low - start) / (end - start), (high - start) / (end - start)]
      enter = Math.max(enter, Math.min(...cuts))
      leave = Math.min(leave, Math.max(...cuts))
    }
    return enter < leave
  })
}

/** A diagram as the router is given it. */
const shapesOf = (model: Model): Shape[] => model.nodes.map((node) => ({ id: node.id, ...shapeBoxOf(model, node, packs), group: kindOf(node) === 'group', note: kindOf(node) === 'note' }))
const linksOf = (model: Model): Link[] => model.edges.map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, line: lineOf(edge), label: wordsOf(edge), badge: true }))
/** The names of the connections whose line goes through a block they do not join. */
const crossingIds = (shapes: Shape[], links: Link[], routes: ReadonlyMap<string, Route>) =>
  links.filter(({ id, from, to }) => shapes.some((block) => !block.group && !block.note && block.id !== from && block.id !== to && runsThrough(routes.get(id)!, block))).map(({ id }) => id)

// Issue #644: "reads" ran down through Payments DB to Redis, and read as a line from the one to the other.
describe('the outline of issue #644', () => {
  const drawn = async (direction: 'right' | 'down') => {
    const built = systemFromOutline('Checkout API\n  Payments DB\n  Redis\n  Stripe\n  Kafka', [core])
    if (!built.ok) throw new Error(built.trouble)
    return tidyDiagram(built.model, direction)
  }

  // The app lays an outline out left to right as it draws it, so the first is also the diagram as first drawn.
  it.each(['right', 'down'] as const)('has no line through a block it does not join, and no words or badge on another’s, laid out %s', async (direction) => {
    const model = await drawn(direction)
    const [shapes, links] = [shapesOf(model), linksOf(model)]
    const routes = routeLinks(shapes, links)

    expect(links).toHaveLength(4)
    expect(crossingIds(shapes, links, routes)).toEqual([])
    const marks = [...routes].flatMap(([id, route]) => [route.label, route.badge].flatMap((box) => (box ? [{ id, box }] : [])))
    expect(marks.length).toBeGreaterThanOrEqual(4)
    for (const one of marks) for (const other of marks) if (one.id !== other.id) expect(overlaps(one.box, other.box), `${one.id} and ${other.id}`).toBe(false)
  })

  it('is exported with the same lines as the canvas draws', async () => {
    const model = await drawn('right')
    const colours = new Proxy({}, { get: () => '#000000' }) as Parameters<typeof svgOf>[3]
    const svg = svgOf(model, [core], { look: 'light', scale: 1 }, colours)

    for (const route of routesOf(model, new Set(), [core]).values()) expect(svg).toContain(`d="${route.d}"`)
  })
})

describe('the picture of a diagram whose lines run outside its blocks', () => {
  it('is large enough for all of each line and its words', () => {
    const at = { a: { x: 0, y: 0, w: 200, h: 64 }, middle: { x: 232, y: 0, w: 200, h: 64 }, b: { x: 464, y: 0, w: 200, h: 64 } }
    const drawing = { ...model([node('a', 'service'), node('middle', 'service'), node('b', 'service')], ['one', 'two', 'three'].map((id) => ({ ...edge('a', 'b', {}, id), label: 'asks' }))), layout: at }
    const colours = new Proxy({}, { get: () => '#000000' }) as Parameters<typeof svgOf>[3]
    const svg = svgOf(drawing, [core], { look: 'light', scale: 1 }, colours)
    const [x, y, w, h] = /viewBox="([^"]+)" width/.exec(svg)![1]!.split(' ').map(Number) as [number, number, number, number]

    const routes = [...routesOf(drawing, new Set(), [core]).values()]
    expect(Math.min(...routes.flatMap(({ points }) => points.map((point) => point.y)))).toBeLessThan(-48)
    for (const { points, label } of routes) {
      for (const box of [...points.map((point) => ({ ...point, w: 0, h: 0 })), ...(label ? [label] : [])]) {
        expect(box.x).toBeGreaterThan(x)
        expect(box.y).toBeGreaterThan(y)
        expect(box.x + box.w).toBeLessThan(x + w)
        expect(box.y + box.h).toBeLessThan(y + h)
      }
    }
  })
})

describe('a line with a block in its way', () => {
  const between = [shape('a'), shape('middle', 300), shape('b', 600)]

  it('goes round the block, and keeps off it', () => {
    const route = routeLinks(between, [link('ab', 'a', 'b')]).get('ab')!

    expect(runsThrough(route, { x: 292, y: -8, w: 216, h: 80 })).toBe(false)
    expect(route.points.length).toBeGreaterThan(2)
  })

  it('leaves by another side where that is the shortest clear way', () => {
    // The blocks of a column, the last of them further down than across: the line leaves the bottom and turns once.
    const column = [shape('a'), shape('near', 300, 170), shape('far', 300, 330)]

    expect(pointsOf(column, [link('af', 'a', 'far')])).toEqual([{ x: 188, y: 64 }, { x: 188, y: 342 }, { x: 300, y: 342 }])
  })

  it('keeps the sharp corners it asks for', () => {
    const { d } = routeLinks(between, [link('ab', 'a', 'b', 'angled')]).get('ab')!

    expect(d).not.toContain('Q')
    expect(d.match(/L/g)!.length).toBeGreaterThan(1)
  })

  it.each(['straight', 'curved'] as const)('stays %s where that was chosen', (line) => {
    const alone = [between[0]!, between[2]!]

    expect(routeLinks(between, [link('ab', 'a', 'b', line)]).get('ab')!.d).toBe(routeLinks(alone, [link('ab', 'a', 'b', line)]).get('ab')!.d)
  })

  it.each(['note', 'group'] as const)('crosses a %s as it did', (kind) => {
    const shapes = [between[0]!, { ...between[1]!, [kind]: true }, between[2]!]

    expect(pointsOf(shapes, [link('ab', 'a', 'b')])).toEqual([{ x: 200, y: 32 }, { x: 600, y: 32 }])
  })

  it('is drawn as before where there is no clear way', () => {
    // The first block lies wholly under a larger one, so every way out of it is covered.
    const shapes = [shape('a'), shape('lid', -300, -300, 800, 664), shape('b', 600)]

    expect(pointsOf(shapes, [link('ab', 'a', 'b')])).toEqual([{ x: 200, y: 32 }, { x: 600, y: 32 }])
  })

  it('does not take the place of a line that turns out to have no way round', () => {
    // The long line above starts under a larger block, so it stays where a detour of the first would run.
    const shapes = [shape('a'), shape('middle', 232), shape('b', 464), shape('west', -600, -60), shape('lid', -640, -200, 280, 400), shape('east', 900, -60)]
    const routes = routeLinks(shapes, [link('ab', 'a', 'b'), link('long', 'west', 'east')])
    const [first, long] = [routes.get('ab')!, routes.get('long')!]

    expect(crossingIds(shapes, [link('ab', 'a', 'b'), link('long', 'west', 'east')], routes)).toEqual(['long'])
    const level = piecesOf(first).filter(({ from, to }) => from.y === to.y).map(({ from }) => from.y)
    const at = long.points[0]!.y
    for (const y of level) expect(Math.abs(y - at)).toBeGreaterThanOrEqual(LINK_GAP / 2)
  })

  it('keeps room from another line that goes round the same block', () => {
    const links = [link('one', 'a', 'b'), link('two', 'a', 'b'), link('back', 'b', 'a')]
    const routes = routeLinks(between, links)

    expect(crossingIds(between, links, routes)).toEqual([])
    const runs = links.flatMap(({ id }) => piecesOf(routes.get(id)!).map(({ from, to }) => ({ id, x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) })))
    for (const one of runs) {
      for (const other of runs) {
        if (one.id === other.id || one.w >= one.h !== other.w >= other.h) continue
        const near = LINK_GAP / 2 - 0.01
        expect(overlaps({ x: one.x - near, y: one.y - near, w: one.w + 2 * near, h: one.h + 2 * near }, other), `${one.id} and ${other.id}`).toBe(false)
      }
    }
  })
})

/** Every diagram that ships with the app: the drawn systems, the example that is always there, and the sample of each pack. */
const files = import.meta.glob<string>('../../examples/*.json', { eager: true, query: '?raw', import: 'default' })
const orders = ordersBundle([core])
const shipped: { name: string; model: unknown }[] = [
  ...Object.entries(files).flatMap(([path, text]) => {
    const parsed = JSON.parse(text) as { diagrams?: { model: unknown }[] }
    return (parsed.diagrams?.map(({ model }) => model) ?? [parsed]).map((model, at) => ({ name: `${path.split('/').at(-1)} ${at + 1}`, model }))
  }),
  ...[orders, ...(orders.others ?? [])].map(({ name, model }) => ({ name, model })),
  ...examplesOf(packs).map(({ name, model }) => ({ name, model })),
]

describe('the lines of every example, as drawn and tidied both ways', () => {
  it('reads every example', () => {
    expect(shipped).toHaveLength(30)
  })

  it.each(shipped)('$name: a clear line is the line it was, and a line that moved is clear', async ({ model: given }) => {
    const opened = await parseModel(given, packs)
    if (!opened.ok) throw new Error(opened.errors.join('; '))
    for (const model of [opened.model, await tidyDiagram(opened.model, 'right'), await tidyDiagram(opened.model, 'down')]) {
      const [shapes, links] = [shapesOf(model), linksOf(model)]
      // With every block taken for a note there is nothing to go round, so these are the usual lines.
      const usual = routeLinks(shapes.map((one) => ({ ...one, note: true })), links)
      const routes = routeLinks(shapes, links)
      const crossedBefore = new Set(crossingIds(shapes, links, usual))
      const crossesNow = crossingIds(shapes, links, routes)

      for (const { id } of links) if (!crossedBefore.has(id) || crossesNow.includes(id)) expect(routes.get(id)!.d, id).toBe(usual.get(id)!.d)
      // Most have a way round. The crowded ones that have none are drawn as they were.
      expect(crossesNow.length).toBeLessThanOrEqual(Math.max(2, crossedBefore.size / 2))
    }
  })
})
