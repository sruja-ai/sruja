import { describe, expect, it } from 'vitest'
import { routesOf } from '../../canvas/routing.ts'
import type { Route } from '../../canvas/routing.ts'
import { blockHeight, blockLines } from '../../model/blockText.ts'
import { rectOf } from '../../model/groups.ts'
import type { Rect } from '../../model/groups.ts'
import { bandsOf } from '../../model/layers.ts'
import { overlapsOf } from '../../model/overlaps.ts'
import type { Point } from '../../model/ops.ts'
import { blockSummary } from '../../model/summary.ts'
import type { ModelNode } from '../../model/types.ts'
import { parseModel } from '../../model/validate.ts'
import { runRules } from '../../rules/engine.ts'
import { model } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { examplesOf } from '../resolve.ts'
import { bookingExample } from './example.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]

/* The pack's sample: the inside of a booking service. It is what a person new to the pack opens, so it opens cleanly, reads from top to
 * bottom, and is asked about the two things drawn wrong in it on purpose and about nothing else. */

type Piece = readonly [Point, Point]

/** The straight pieces of a connection's line. */
const pieces = (route: Route): Piece[] => route.points.slice(1).map((to, at) => [route.points[at]!, to])

/** True when a piece of a line goes through a block, rather than only up to its edge. */
function passesOver([from, to]: Piece, over: Rect): boolean {
  for (let step = 0; step <= 200; step++) {
    const at = step / 200
    const x = from.x + (to.x - from.x) * at
    const y = from.y + (to.y - from.y) * at
    if (x > over.x + 0.5 && x < over.x + over.w - 0.5 && y > over.y + 0.5 && y < over.y + over.h - 0.5) return true
  }
  return false
}

const turn = (at: Point, from: Point, to: Point): number => (from.x - at.x) * (to.y - at.y) - (from.y - at.y) * (to.x - at.x)

/** True when two pieces of line go through each other. */
function crosses([a, b]: Piece, [c, d]: Piece): boolean {
  const one = turn(c, d, a)
  const two = turn(c, d, b)
  const three = turn(a, b, c)
  const four = turn(a, b, d)
  return ((one > 0 && two < 0) || (one < 0 && two > 0)) && ((three > 0 && four < 0) || (three < 0 && four > 0))
}

describe('the sample of the Component design pack', () => {
  /** The sample as it is after a file holding it has been read. It is read once, and each test makes sure it could be. */
  const read = parseModel(bookingExample.model, packs)
  const opened = async () => {
    const result = await read
    expect(result.ok, result.ok ? '' : result.errors.join('; ')).toBe(true)
    return result.ok ? result.model : model()
  }

  it('is offered by the pack, and opens as the app would keep it, with nothing on top of anything else', async () => {
    expect(examplesOf([manifest]).map((example) => [example.id, example.name, example.packId])).toEqual([['component-booking', 'Booking service, inside', manifest.id]])
    const sample = await opened()
    const result = await read

    expect(result.ok && result.warnings).toEqual([])
    expect(overlapsOf(sample)).toEqual([])
    // The example is a file like any other: it says which packs it was drawn with, core first.
    expect(sample.packs.map((ref) => ref.id)).toEqual(['core', manifest.id])
    expect([sample.nodes.length, sample.edges.length]).toEqual([10, 10])
  })

  it('raises the circle and the layer reaching below it, and nothing it was not drawn with', async () => {
    const found = runRules(await opened(), packs)

    expect(found.map((f) => `${f.packId}:${f.ruleId}:${f.targetId}`)).toEqual([
      'component-design:cd-dependency-circle:flow',
      'component-design:cd-dependency-circle:search',
      'component-design:cd-layer-reaching-below:e-ledger',
    ])
  })

  it('has the five kinds of block, and what stands at the edge is reached only through an adapter', async () => {
    const sample = await opened()
    const typeOf = (id: string) => sample.nodes.find((node) => node.id === id)?.type

    expect(new Set(sample.nodes.map((node) => node.type))).toEqual(new Set([...types(), 'externalSystem', 'queue']))
    const atTheEdge = new Set(sample.nodes.filter((node) => node.standIn === true).map((node) => node.id))
    expect([...atTheEdge].toSorted()).toEqual(['gateway', 'queue'])
    for (const edge of sample.edges.filter((edge) => atTheEdge.has(edge.from) || atTheEdge.has(edge.to))) {
      // A line out of the program to the edge starts from an adapter, and a line in from the edge arrives in the program.
      if (atTheEdge.has(edge.to)) expect(typeOf(edge.from), edge.id).toBe('adapter')
      if (atTheEdge.has(edge.from)) expect(typeOf(edge.to), edge.id).toBe('component')
    }
  })

  it('has every line between two layers run upward, except the one planted', async () => {
    const sample = await opened()
    const layers = sample.layers ?? []
    const place = (id: string) => layers.findIndex((layer) => layer.id === sample.nodes.find((node) => node.id === id)?.layer)
    const between = sample.edges.filter((edge) => place(edge.from) >= 0 && place(edge.to) >= 0)

    // Each layer says what it needs as an interface of its own, and the layer below carries it out.
    expect(between.filter((edge) => place(edge.from) > place(edge.to)).map((edge) => edge.id)).toEqual(['e-booking', 'e-prices'])
    expect(between.filter((edge) => place(edge.from) < place(edge.to)).map((edge) => edge.id)).toEqual(['e-ledger'])
    expect(between.filter((edge) => place(edge.from) === place(edge.to)).map((edge) => edge.id)).toEqual(['e-screen', 'e-circle', 'e-circle-back', 'e-price', 'e-held'])
  })

  it('is drawn in the pack\u2019s four layers, each band holding what is in it, with what stands at the edge outside every band', async () => {
    const sample = await opened()
    const bands = bandsOf(sample)

    expect(bands.map((band) => [band.layer.id, band.blocks])).toEqual([
      ['presentation', 2],
      ['application', 4],
      ['domain', 1],
      ['infrastructure', 1],
    ])
    const drawn = sample.nodes.filter((node): node is ModelNode & { layer: string } => node.layer !== undefined)
    expect(drawn.every((node) => node.standIn !== true)).toBe(true)
    expect(sample.nodes.filter((node) => node.layer === undefined).map((node) => node.standIn)).toEqual([true, true])

    const within = (rect: Rect, band: Rect) => band.x <= rect.x && rect.x + rect.w <= band.x + band.w && band.y <= rect.y && rect.y + rect.h <= band.y + band.h
    for (const standIn of sample.nodes.filter((node) => node.standIn === true)) {
      for (const band of bands) expect(within(rectOf(sample, standIn.id), band), `${standIn.id} inside the band of ${band.layer.id}`).toBe(false)
    }
  })

  it('gives every block room for all of its words, so that nothing is cut short', async () => {
    const sample = await opened()

    for (const node of sample.nodes) {
      const lines = blockLines(node.name, blockSummary(packs, node.type, node.props), rectOf(sample, node.id).w)
      expect(lines, node.id).not.toContainEqual(expect.stringMatching(/…$/))
      expect(rectOf(sample, node.id).h, node.id).toBeGreaterThanOrEqual(blockHeight(lines))
    }
  })

  it('has no connection pass over a block it is not joined to, and no two cross', async () => {
    const sample = await opened()
    const routes = sample.edges.map((edge) => ({ edge, route: routesOf(sample).get(edge.id)! }))
    const blocks = sample.nodes.map((node) => ({ id: node.id, rect: rectOf(sample, node.id) }))

    for (const [at, { edge, route }] of routes.entries()) {
      expect(route, edge.id).toBeDefined()
      for (const [from, to] of pieces(route)) {
        for (const { id, rect } of blocks) {
          if (id !== edge.from && id !== edge.to) expect(passesOver([from, to], rect), `${edge.id} over ${id}`).toBe(false)
        }
        for (const { edge: other, route: theirs } of routes.slice(at + 1)) {
          for (const piece of pieces(theirs)) expect(crosses([from, to], piece), `${edge.id} and ${other.id}`).toBe(false)
        }
      }
    }
  })

  it('puts the words on a connection clear of every block', async () => {
    const sample = await opened()

    for (const [id, route] of routesOf(sample)) {
      if (route.label) for (const node of sample.nodes) expect((route.label as Rect).x + (route.label as Rect).w > rectOf(sample, node.id).x && overlaps(route.label!, rectOf(sample, node.id)), `${id} over ${node.id}`).toBe(false)
    }
  })
})

/** Whether a label lies on a block. */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

const types = () => (manifest.palette ?? []).map((entry) => entry.type)
