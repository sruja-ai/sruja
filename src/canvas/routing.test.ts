import { describe, expect, it } from 'vitest'
import { BADGE, LINK_GAP, linkInProgress, routeLinks, spreadOut, WORDS, badgeReachesOf, routesOf } from './routing.ts'
import type { Link, Route, Shape } from './routing.ts'
import { textWidth } from '../model/text.ts'
import type { Rect } from '../model/groups.ts'
import type { Layout, Model, ModelEdge, ModelNode } from '../model/types.ts'
import { edge, node } from '../testing/fixtures.ts'
import type { LineStyle } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'

/** A block 200 wide and 64 tall, with its top-left corner where given. */
const shape = (id: string, x = 0, y = 0, w = 200, h = 64): Shape => ({ id, x, y, w, h })
const link = (id: string, from: string, to: string, label = '', line: LineStyle = 'smooth'): Link => ({ id, from, to, label, line })

/** The corners of each connection's line, in the order the connections were given. */
const lines = (shapes: Shape[], links: Link[]) => links.map(({ id }) => [...routeLinks(shapes, links).get(id)!.points])
const path = (shapes: Shape[], links: Link[], id: string) => routeLinks(shapes, links).get(id)!.d

describe('spreadOut', () => {
  it('leaves places alone when each already has a link’s width of room from the next', () => {
    expect(spreadOut([20, 100, 200], 12, 300)).toEqual([20, 100, 200])
  })

  it('moves places that are too close together apart, about where they were', () => {
    expect(spreadOut([100, 100, 100], 12, 300)).toEqual([100 - LINK_GAP, 100, 100 + LINK_GAP])
    expect(spreadOut([96, 104], 12, 300)).toEqual([88, 112])
  })

  it('keeps the moved places clear of the corners of the edge they are on', () => {
    expect(spreadOut([20, 24, 28], 12, 300)).toEqual([12, 36, 60])
    expect(spreadOut([292, 296, 300], 12, 300)).toEqual([252, 276, 300])
  })

  it('spreads places evenly when there are too many for each to have a link’s width of its own', () => {
    expect(spreadOut([10, 10, 10, 10], 12, 60)).toEqual([12, 28, 44, 60])
  })
})

describe('routeLinks', () => {
  it('joins two blocks that face each other with one straight line between their nearest edges', () => {
    const shapes = [shape('a'), shape('b', 400, 0)]
    const links = [link('ab', 'a', 'b')]

    expect(lines(shapes, links)).toEqual([
      [
        { x: 200, y: 32 },
        { x: 400, y: 32 },
      ],
    ])
    expect(path(shapes, links, 'ab')).toBe('M200 32L400 32')
    expect(routeLinks(shapes, links).get('ab')?.label).toBeNull()
  })

  it('runs straight out of each block a little way and turns with round corners when one is lower than the other', () => {
    const shapes = [shape('a'), shape('b', 400, 200)]
    const links = [link('ab', 'a', 'b')]

    expect(lines(shapes, links)).toEqual([
      [
        { x: 200, y: 52 },
        { x: 300, y: 52 },
        { x: 300, y: 212 },
        { x: 400, y: 212 },
      ],
    ])
    expect(path(shapes, links, 'ab')).toBe('M200 52L286 52Q300 52 300 66L300 198Q300 212 314 212L400 212')
  })

  it('is one straight line, a curve, or a line with sharp corners, as the connection asks', () => {
    const shapes = [shape('a'), shape('b', 400, 200)]

    expect(path(shapes, [link('ab', 'a', 'b', '', 'straight')], 'ab')).toBe('M200 52L400 212')
    expect(path(shapes, [link('ab', 'a', 'b', '', 'curved')], 'ab')).toBe('M200 52C300 52 300 212 400 212')
    expect(path(shapes, [link('ab', 'a', 'b', '', 'angled')], 'ab')).toBe('M200 52L300 52L300 212L400 212')
  })

  it('goes one line from top to bottom between blocks that are one above the other', () => {
    const shapes = [shape('a'), shape('b', 50, 300)]

    expect(lines(shapes, [link('ab', 'a', 'b')])).toEqual([
      [
        { x: 125, y: 64 },
        { x: 125, y: 300 },
      ],
    ])
  })

  it('runs two connections between the same two blocks side by side, each a link’s width from the other', () => {
    const shapes = [shape('a'), shape('b', 400, 0)]
    const links = [link('ab', 'a', 'b'), link('ba', 'b', 'a')]

    expect(lines(shapes, links)).toEqual([
      [
        { x: 200, y: 20 },
        { x: 400, y: 20 },
      ],
      [
        { x: 400, y: 44 },
        { x: 200, y: 44 },
      ],
    ])
  })

  it('fans three connections out of one block to three others, each from a point of its own', () => {
    const shapes = [shape('a'), shape('top', 400, -150), shape('middle', 400, 0), shape('bottom', 400, 150)]
    const links = [link('up', 'a', 'top'), link('along', 'a', 'middle'), link('down', 'a', 'bottom')]

    // Too many to give each a link's width, so they are spread over the edge from corner to corner.
    expect(lines(shapes, links)).toEqual([
      [
        { x: 200, y: 12 },
        { x: 300, y: 12 },
        { x: 300, y: -98 },
        { x: 400, y: -98 },
      ],
      [
        { x: 200, y: 32 },
        { x: 400, y: 32 },
      ],
      [
        { x: 200, y: 52 },
        { x: 300, y: 52 },
        { x: 300, y: 162 },
        { x: 400, y: 162 },
      ],
    ])
  })

  it('gives two connections that would run down the same stretch one after the other a lane each', () => {
    const shapes = [shape('s'), shape('t', 600, 300), shape('u', 0, 200), shape('v', 600, 364)]
    const links = [link('st', 's', 't'), link('uv', 'u', 'v')]

    // Left to themselves, both would run down the middle of the gap between the columns.
    expect(lines(shapes, links)).toEqual([
      [
        { x: 200, y: 52 },
        { x: 400 - LINK_GAP / 2, y: 52 },
        { x: 400 - LINK_GAP / 2, y: 312 },
        { x: 600, y: 312 },
      ],
      [
        { x: 200, y: 252 },
        { x: 400 + LINK_GAP / 2, y: 252 },
        { x: 400 + LINK_GAP / 2, y: 376 },
        { x: 600, y: 376 },
      ],
    ])
  })

  it('leaves alone two connections that share a channel but not a stretch of it', () => {
    const shapes = [shape('s'), shape('t', 600, 400), shape('u', 0, 1000), shape('v', 600, 1300)]
    const links = [link('st', 's', 't'), link('uv', 'u', 'v')]

    expect(lines(shapes, links).map((points) => points[1])).toEqual([
      { x: 400, y: 52 },
      { x: 400, y: 1052 },
    ])
  })

  it('loops out of the right edge of a block that is joined to itself', () => {
    const route = routeLinks([shape('a')], [link('aa', 'a', 'a')]).get('aa')

    expect(route?.points).toEqual([
      { x: 200, y: 19.2 },
      { x: 236, y: 19.2 },
      { x: 236, y: 44.8 },
      { x: 200, y: 44.8 },
    ])
    expect(route?.d).toBe('M200 19.2L223.2 19.2Q236 19.2 236 32Q236 44.8 223.2 44.8L200 44.8')
  })

  it('leaves out a connection whose block is not there, or has no size yet', () => {
    const nowhere = routeLinks([shape('a')], [link('ax', 'a', 'gone')])
    const unmeasured = routeLinks([shape('a'), shape('b', 400, 0, 0, 0)], [link('ab', 'a', 'b')])

    expect(nowhere.size).toBe(0)
    expect(unmeasured.size).toBe(0)
  })

  it('draws a line to a group that stands for blocks moved to another diagram, from the side that faces the other block', () => {
    // Blocks moved to a diagram of their own leave one group behind, and the connections that reached them reach that group.
    const group: Shape = { ...shape('grp', 400, 200, 240, 72), group: true }
    const shapes = [shape('src'), group, shape('store', 900, 100)]
    const links = [link('e1', 'src', 'grp', 'files'), link('e2', 'grp', 'store', 'rows')]
    const routes = routeLinks(shapes, links)

    expect([...routes.keys()]).toEqual(['e1', 'e2'])
    // One arrives on the group's left edge, as near its corner as a line may; the other leaves from its right edge.
    expect(routes.get('e1')!.points.at(-1)).toEqual({ x: 400, y: 212 })
    expect(routes.get('e2')!.points[0]?.x).toBe(640)
  })
})

describe('the words on a connection', () => {
  const width = textWidth('nightly files', 11.5) + 8

  it('sit in the middle of the longest stretch of the line, in a box as wide as they are', () => {
    const label = routeLinks([shape('a'), shape('b', 400, 0)], [link('ab', 'a', 'b', 'nightly files')]).get('ab')?.label

    expect(label).toEqual({ x: 300 - width / 2, y: 32 - 9, w: width, h: 18 })
  })

  it('stand beside the line when a block covers where they would sit on it', () => {
    // A tall block hangs over the gap from above, ending just above the line.
    const shapes = [shape('a'), shape('b', 400, 0), shape('over', 150, -200, 300, 220)]

    expect(routeLinks(shapes, [link('ab', 'a', 'b', 'nightly files')]).get('ab')?.label).toEqual({ x: 300 - width / 2, y: 45 - 9, w: width, h: 18 })
  })

  it('step along the line when another connection crosses it where they would go', () => {
    // A connection from above to below crosses the gap in its middle.
    const shapes = [shape('a'), shape('b', 400, 0), shape('c', 180, -300), shape('d', 180, 200)]

    // The words take the last clear stretch of the line, as near the arrow as they may come.
    expect(routeLinks(shapes, [link('ab', 'a', 'b', 'nightly files'), link('cd', 'c', 'd')]).get('ab')?.label?.x).toBe(400 - 20 - width)
  })

  it('stand clear of the arrow at the end of the line', () => {
    const shapes = [shape('a'), shape('b', 310, 0)]

    // The gap is 110 wide, so the middle of it would bring the words nearer the arrow than that.
    expect(routeLinks(shapes, [link('ab', 'a', 'b', 'nightly files')]).get('ab')?.label).toEqual({ x: 310 - 20 - width, y: 32 - 9, w: width, h: 18 })
  })
})

// Found by hand: in a gap 80 wide, "WebSocket · streams" stood with both its ends under the blocks its line joined, and
// "HTTP · uses" from one block to the other.
describe('the words on a connection where the line has not the room for them on one line', () => {
  const wide = (words: string) => textWidth(words, 11.5) + 8
  // The route of a connection between two blocks that face each other with `gap` between them, with what else is given drawn.
  const between = (gap: number, label: string, badge = false, shapes: Shape[] = [shape('a'), shape('b', 200 + gap, 0)]) =>
    routeLinks(shapes, [{ ...link('ab', 'a', 'b', label), badge }]).get('ab')!

  it('are set on as many lines as it takes to keep every word, in the middle of the gap and as far from both blocks as words are kept', () => {
    const route = between(80, 'WebSocket · streams')

    // The separator is left out where the line breaks after it.
    expect([route.lines, route.whole]).toEqual([['WebSocket', 'streams'], true])
    expect(route.label).toEqual({ x: 240 - wide('WebSocket') / 2, y: 32 - 18, w: wide('WebSocket'), h: 36 })
    expect(between(80, 'SQL · reads and writes').lines).toEqual(['SQL', 'reads and', 'writes'])
  })

  it('stay on one line where they fit in the gap, near as that is', () => {
    // 71 across in a gap of 80, 4 and a half from each block.
    const route = between(80, 'HTTP · uses')
    expect(route.lines).toEqual(['HTTP · uses'])
    expect(route.label).toEqual({ x: 240 - wide('HTTP · uses') / 2, y: 32 - 9, w: wide('HTTP · uses'), h: 18 })
  })

  it('stand as near the blocks as reads where that is what it takes to keep every word', () => {
    // In a gap of 40 the words cannot keep the 8 from each block that they are kept elsewhere.
    const route = between(40, 'SQL · reads')
    const label = route.label!

    expect([route.lines, route.whole]).toEqual([['SQL', 'reads'], true])
    // The words themselves, inside the box they take up, keep 2 from each block.
    expect(label.x + 4).toBeGreaterThanOrEqual(200 + 2)
    expect(label.x + label.w - 4).toBeLessThanOrEqual(240 - 2)
  })

  it('stay on one line in the gap where they fit in it, however near the blocks, and are left out only where nothing else can be done', () => {
    // 38 and a half across in a gap of 40: within the half of the padding that a word may go under a block.
    const route = between(40, 'orders')
    expect([route.lines, route.whole, route.label?.y]).toEqual([['orders'], true, 32 - 9])

    // In a gap of 36 the one word does not fit, and on one line it goes over the blocks whole.
    const moved = between(36, 'orders')
    expect([moved.lines, moved.whole, moved.label?.y]).toEqual([['orders'], true, -13 - 18])

    // With something over the blocks and under them, one line of it is set in the gap, the rest left out, and the whole of it kept for a hover.
    const cut = between(36, 'orders', false, [shape('a'), shape('b', 236, 0), { id: 'over', x: 100, y: -200, w: 300, h: 183 }, { id: 'under', x: 100, y: 97, w: 300, h: 100 }])
    expect([cut.lines, cut.whole]).toEqual([['orde…'], false])
  })

  it('stand over the two blocks, above them, where the gap has not the room for a whole word on any line', () => {
    // No line of it whole in a gap of 40, where the widest word is 62 across.
    const moved = between(40, 'WebSocket · streams')
    expect([moved.lines, moved.whole]).toEqual([['WebSocket · streams'], true])
    // Over the middle of the line, its bottom clear of the badge of a block's questions, which stands 9 over its corner, and 4 more.
    expect(moved.label).toEqual({ x: 220 - wide('WebSocket · streams') / 2, y: -13 - 18, w: wide('WebSocket · streams'), h: 18 })

    // And more words than three lines hold in a gap of 80.
    expect(between(80, 'This is a long label someone wrote').lines).toEqual(['This is a long label someone wrote'])
  })

  it('stand under the two blocks where something already stands over them, and on the line, shortened, where something stands under them too', () => {
    const shapes = [shape('a'), shape('b', 240, 0)]
    // Over the blocks, ending 4 above where the words would stand.
    const over: Shape = { id: 'over', x: 100, y: -200, w: 300, h: 183 }
    const under = between(40, 'WebSocket · streams', false, [...shapes, over])
    expect([under.lines, under.label?.y, under.whole]).toEqual([['WebSocket · streams'], 64 + 13, true])

    // Under them as well, beginning 4 below where the words would stand.
    const both = between(40, 'WebSocket · streams', false, [...shapes, over, { id: 'under', x: 100, y: 97, w: 300, h: 100 }])
    expect(both.lines).toHaveLength(2)
    expect(both.lines.every((line) => line.endsWith('…'))).toBe(true)
    expect(both.whole).toBe(false)
    // The whole of it is kept for the connection to say while its words are hovered.
    expect(between(80, 'WebSocket · streams').whole).toBe(true)
  })

  it('are not moved off a line that is not one straight stretch', () => {
    // The second block lower, so the line runs out of each block and turns: its longest stretch is 56 across, and no whole word fits it.
    const route = routeLinks([shape('a'), shape('b', 300, 80)], [link('ab', 'a', 'b', 'WebSocket · streams')]).get('ab')!

    expect(route.whole).toBe(false)
    expect(route.lines.some((line) => line.endsWith('…'))).toBe(true)
  })

  it('give the badge of the connection’s questions its place after the words, level with their middle', () => {
    const route = between(80, 'SQL · reads', true)
    const label = route.label!

    expect(route.lines).toEqual(['SQL', 'reads'])
    expect(route.badge?.x).toBeCloseTo(label.x + label.w + 4, 9)
    expect(route.badge?.y).toBe(label.y + label.h / 2 - 9)
  })

  it('stay on one line where they have the room on it, and where the longest stretch of the line runs end-on', () => {
    // The same words in a gap of 200.
    expect(between(200, 'WebSocket · streams').lines).toEqual(['WebSocket · streams'])
    // One block above the other with 40 between them: the words are as wide as the room beside the line, not as the line is long.
    const stacked = routeLinks([shape('a'), shape('b', 0, 104)], [link('ab', 'a', 'b', 'WebSocket · streams')]).get('ab')!

    expect(stacked.lines).toEqual(['WebSocket · streams'])
    // Too short for the words to clear both ends, so in the middle of it.
    expect(stacked.label).toEqual({ x: 100 - wide('WebSocket · streams') / 2, y: 84 - 9, w: wide('WebSocket · streams'), h: 18 })

    // The same in a corridor with walls either side, 40 of it above and below: the length of the stretch is not the room for the words,
    // so they are left as they were, over the walls.
    const walls = [shape('a', 100, 0), shape('b', 100, 104), shape('left', -300, 64, 490, 40), shape('right', 210, 64, 400, 40)]
    const corridor = routeLinks(walls, [link('ab', 'a', 'b', 'WebSocket · streams')]).get('ab')!

    expect([corridor.lines, corridor.whole]).toEqual([['WebSocket · streams'], true])
  })
})

describe('the badge of a connection’s questions', () => {
  const shapes = [shape('a'), shape('b', 400, 0)]
  const width = textWidth('nightly files', 11.5) + 8
  const asked = (id: string, from: string, to: string, label = ''): Link => ({ ...link(id, from, to, label), badge: true })

  it('is left out of a connection that has no open questions', () => {
    expect(routeLinks(shapes, [link('ab', 'a', 'b', 'nightly files')]).get('ab')?.badge).toBeNull()
  })

  it('sits in the middle of the line, in a box of its own, where the connection has no words', () => {
    expect(routeLinks(shapes, [asked('ab', 'a', 'b')]).get('ab')).toMatchObject({ label: null, badge: { x: 300 - 9, y: 32 - 9, w: 18, h: 18 } })
  })

  it('comes after the words of its connection, the two together where the words alone would be', () => {
    const route = routeLinks(shapes, [asked('ab', 'a', 'b', 'nightly files')]).get('ab')!
    const whole = width + 4 + 18

    expect(route.label).toEqual({ x: 300 - whole / 2, y: 32 - 9, w: width, h: 18 })
    expect(route.badge).toEqual({ x: 300 + whole / 2 - 18, y: 32 - 9, w: 18, h: 18 })
  })

  it('steps aside where a block covers its place, as the words do', () => {
    const hanging = [shape('a'), shape('b', 400, 0), shape('over', 150, -200, 300, 220)]

    expect(routeLinks(hanging, [asked('ab', 'a', 'b')]).get('ab')?.badge).toEqual({ x: 300 - 9, y: 45 - 9, w: 18, h: 18 })
  })

  it('keeps the words and badge of a line that crosses a block off the block it crosses', () => {
    // A line drawn straight by choice, through the middle of another block: no place along the line is
    // clear of it, so the words and badge step above or below the block they would cover, as the
    // words of a too-short stretch go over the blocks they join.
    const shapes = [shape('a'), shape('web', 280, 0), shape('b', 560, 0)]
    const route = routeLinks(shapes, [{ ...asked('ab', 'a', 'b', 'reads and writes'), line: 'straight' }]).get('ab')!
    const web = { x: 280, y: 0, w: 200, h: 64 }
    for (const box of [route.label, route.badge]) {
      const apart = box!.x + box!.w <= web.x || web.x + web.w <= box!.x || box!.y + box!.h <= web.y || web.y + web.h <= box!.y
      expect(apart, `${JSON.stringify(box)} stands on the block it crosses`).toBe(true)
    }
  })

  it('does not step for a block the words only graze: they keep the place they would have had', () => {
    // Two tall blocks lie over the line and cover every place along it, but the middle box only
    // grazes each — four pixels in, not beyond the half of the padding a word may go under a block
    // where it still fits its stretch. That shallow a cover is not worth moving the words for:
    // with the blocks there or not, they land in exactly the same place.
    const shapes = [shape('a'), shape('rTop', 230, -250, 300, 277), shape('rBottom', 230, 37, 300, 213), shape('b', 560, 0)]
    const route = routeLinks(shapes, [asked('ab', 'a', 'b', 'reads and writes')]).get('ab')!
    const open = routeLinks([shape('a'), shape('b', 560, 0)], [asked('ab', 'a', 'b', 'reads and writes')]).get('ab')!
    expect(route.label).toEqual(open.label)
    expect(route.badge).toEqual(open.badge)
  })

  it('steps a whole block off a tall block it crosses, and no further than one badge from its edge', () => {
    // A tall block covers the middle deeply: the words step above its top edge — further from the
    // line they belong to than a short block would put them, but the clear place a step finds. The
    // step is bounded: one badge's half and the words' own distance from a block, and the words
    // stay one line at the middle's place along the line.
    const shapes = [shape('a'), shape('web', 280, -100, 200, 264), shape('b', 560, 0)]
    const route = routeLinks(shapes, [{ ...asked('ab', 'a', 'b', 'reads and writes'), line: 'straight' }]).get('ab')!
    const web = { x: 280, y: -100, w: 200, h: 264 }
    for (const box of [route.label, route.badge]) {
      const apart = box!.x + box!.w <= web.x || web.x + web.w <= box!.x || box!.y + box!.h <= web.y || web.y + web.h <= box!.y
      expect(apart, `${JSON.stringify(box)} stands on the tall block it crosses`).toBe(true)
    }
    expect(route.label!.h).toBe(18)
    expect(Math.abs(web.y - (route.label!.y + route.label!.h) - (BADGE.size / 2 + WORDS.fromBlock))).toBeLessThan(0.5)
  })

  // The billing fixture as tidy lays it out: one service, the store and the queue it hands work to,
  // each line carrying its own badge. Nothing of one line may stand on anything of another, or the
  // two cannot be told apart or picked apart.
  it('keeps the lines of a fork apart, each with its words and badge to itself', () => {
    // A rank pair with the room tidy leaves between the ranks, and the two blocks of the far rank.
    const tidy = [shape('svc', 0, 200, 180, 64), shape('db', 276, 100, 180, 64), shape('queue', 276, 300, 180, 64)]
    const ask = (id: string, to: string): Link => ({ ...link(id, 'svc', to), badge: true })

    const routes = routeLinks(tidy, [ask('sd', 'db'), ask('sq', 'queue')])

    // Each line leaves the service at a point of its own.
    const sd = routes.get('sd')!
    const sq = routes.get('sq')!
    expect(Math.abs(sd.points[0]!.y - sq.points[0]!.y)).toBeGreaterThanOrEqual(LINK_GAP)

    // And nothing drawn for one line stands on anything drawn for the other, nor on a block.
    const drawn = (route: Route) => [route.label, route.badge].filter((box) => box !== null)
    const blocks = tidy.map(({ x, y, w, h }) => ({ x, y, w, h }))
    for (const mine of [drawn(sd), drawn(sq)]) {
      for (const box of mine) {
        for (const other of [...drawn(sd), ...drawn(sq), ...blocks]) {
          if (other === box) continue
          const apart = box.x + box.w <= other.x || other.x + other.w <= box.x || box.y + box.h <= other.y || other.y + other.h <= box.y
          expect(apart, `${JSON.stringify(box)} stands on ${JSON.stringify(other)}`).toBe(true)
        }
      }
    }
  })
})

describe('linkInProgress', () => {
  it('leaves from the nearest edge towards the pointer and turns the way a finished connection does', () => {
    expect(linkInProgress({ x: 0, y: 0, w: 200, h: 64 }, { x: 400, y: 100 })).toBe('M200 52L286 52Q300 52 300 66L300 86Q300 100 314 100L400 100')
  })

  it('is one line when the pointer is straight out from the block', () => {
    expect(linkInProgress({ x: 0, y: 0, w: 200, h: 64 }, { x: 400, y: 40 })).toBe('M200 40L400 40')
  })
})

describe('badgeReachesOf', () => {
  /** A model whose blocks sit where given, the way a diagram's own layout does. */
  const withLayout = (nodes: ModelNode[], edges: ModelEdge[], layout: Record<string, Layout>): Model => ({
    version: 1, nodes, edges, layout, dismissed: [], packs: [],
  })
  const at = (x: number, y: number, w: number, h: number): Layout => ({ x, y, w, h })

  it('says where a questioned connection’s badge stands over a block’s bottom band, from the block’s right edge', () => {
    // Two aligned blocks one above the other: the line leaves the upper block's bottom edge at the
    // middle they share, and its badge hangs there, half a badge each way of the middle.
    const m = withLayout([node('upper', 'service'), node('lower', 'service')], [edge('upper', 'lower')], {
      upper: at(0, 0, 140, 160),
      lower: at(0, 208, 140, 80),
    })
    const routes = routesOf(m, new Set(['upper->lower']))
    expect(badgeReachesOf(m, routes)).toEqual(new Map([['upper', [{ left: 70 - 9, right: 70 + 9 }]]]))
  })

  it('says nothing of a connection that is not asked about, or that runs beside a block, not under it', () => {
    const m = withLayout(
      [node('left', 'service'), node('right', 'service'), node('unplaced', 'service')],
      [edge('left', 'right'), edge('unplaced', 'right')],
      { left: at(0, 0, 200, 64), right: at(400, 0, 200, 64) },
    )
    // Asked, the badge of the line that runs beside stands over neither block's bottom band.
    expect(badgeReachesOf(m, routesOf(m, new Set(['left->right', 'unplaced->right'])))).toEqual(new Map())
  })

  it('says where the badges of connections given a lane each were drawn to stand, not where they asked', () => {
    // Three parallel connections between the same two blocks: each is given its own place along
    // the bottom edge before the lines are drawn, a link's width from the next, so that is where
    // their badges hang and where the mark must step aside.
    const m = withLayout(
      [node('upper', 'service'), node('lower', 'service')],
      [edge('upper', 'lower', {}, 'e1'), edge('upper', 'lower', {}, 'e2'), edge('upper', 'lower', {}, 'e3')],
      { upper: at(0, 0, 140, 400), lower: at(0, 432, 140, 80) },
    )
    const routes = routesOf(m, new Set(['e1', 'e2', 'e3']))
    expect(badgeReachesOf(m, routes)).toEqual(
      new Map([['upper', [{ left: 85, right: 103 }, { left: 61, right: 79 }, { left: 37, right: 55 }]]]),
    )
  })
})

describe('connection evidence on the canvas', () => {
  it('reserves room for an unknown prompt even without a label, separately from review', () => {
    const [route] = routeLinks([shape('a'), shape('b', 480)], [
      { ...link('edge', 'a', 'b'), unknown: true, badge: true },
    ]).values()
    expect(route?.label).not.toBeNull()
    expect(route!.badge!.x - (route!.label!.x + route!.label!.w)).toBeGreaterThanOrEqual(24)
  })

  it('leaves room for the word assumed on a connection without text', () => {
    const [route] = routeLinks([shape('a'), shape('b', 480)], [
      { ...link('edge', 'a', 'b'), assumed: true },
    ]).values()
    expect(route!.label!.w).toBeGreaterThanOrEqual(textWidth('assumed', WORDS.size))
    expect(route!.lines).toEqual([''])
  })
})

/** The room a block's count or evidence mark takes outside its block, from the CSS of its drawing (issue #1406). */
const countZoneOf = (block: Shape): Rect => ({ x: block.x + block.w, y: block.y - 11, w: 11, h: 11 })
const evidenceZoneOf = (block: Shape): Rect => ({ x: block.x - 11, y: block.y - 11, w: 11, h: 11 })

/** How far `box` reaches into `zone` on each axis; either negative means they are apart. */
const reachInto = (box: Rect, zone: Rect): { w: number; h: number } => ({
  w: Math.min(box.x + box.w, zone.x + zone.w) - Math.max(box.x, zone.x),
  h: Math.min(box.y + box.h, zone.y + zone.h) - Math.max(box.y, zone.y),
})

describe('the badges a block carries over its corners', () => {
  it.each([
    { x: 240, y: 146, counted: true },
    { x: 340, y: 108, counted: false },
  ])('keeps a nearby connection above the full top of a badge at $x, $y', ({ x, y, counted }) => {
    const mark = { ...shape('mark', x, y, 100, 60), counted, unproven: !counted }
    const [route] = routeLinks([shape('a', 0, 100, 160), shape('b', 640, 100, 160), mark], [
      link('l', 'a', 'b', 'sends payment', 'angled'),
    ]).values()
    const { w, h } = reachInto(route!.label!, { x: counted ? x + mark.w - 13 : x - 11, y: y - 11, w: 24, h: 11 })
    expect(Math.min(w, h)).toBeLessThanOrEqual(0)
  })

  it.each(['count', 'evidence'])('keeps wrapped words clear of the side of the %s badge', (kind) => {
    const a = { ...shape('a', 0, 100, 160, 62), counted: kind === 'count' }
    const b = { ...shape('b', 262, 100, 160, 62), unproven: kind === 'evidence' }
    const [route] = routeLinks([a, b], [
      link('l', 'a', 'b', 'synchronous payment ledger writes retry retry', 'angled'),
    ]).values()
    const { w, h } = reachInto(route!.label!, { x: a.counted ? a.w : b.x - 11, y: 89, w: 11, h: 24 })
    expect(Math.min(w, h)).toBeLessThanOrEqual(0)
  })

  // A count hangs at a block's top-right corner at every zoom, and words placed tight against the
  // block ran under it: at the audited fit of 65% the count covered the start of these very words.
  // The corner's room is an obstacle now, so the words stand beside the line instead.
  it('keeps the words of a questioned block’s connection off the count at its corner', () => {
    const a = { ...shape('a', 100, 100, 160, 30), counted: true }
    const [route] = routeLinks([a, shape('b', 520, 100, 160, 30)], [
      { ...link('l', 'a', 'b', 'synchronous payment ledger writes retry retry', 'angled') },
    ]).values()
    const { w, h } = reachInto(route!.label!, countZoneOf(a))
    expect(Math.min(w, h)).toBeLessThanOrEqual(0)
  })

  // Where the block is left unmarked, today's tight place against its edge stays as it was, so
  // nothing else on the canvas moves.
  it('stands the words of an unmarked block’s connection as near its corner as before', () => {
    const [route] = routeLinks([shape('a', 100, 100, 160, 30), shape('b', 520, 100, 160, 30)], [
      { ...link('l', 'a', 'b', 'synchronous payment ledger writes retry retry', 'angled') },
    ]).values()
    expect(route!.label!.x).toBeCloseTo(264.64625, 3)
  })

  // The mark of unknown evidence hangs at the top-left corner: words arriving along a line that
  // meets a short block near its top keep off it, as they keep off a count at the other corner.
  it('keeps arriving words off the mark of unknown evidence at its block’s corner', () => {
    const a = { ...shape('a', 520, 100, 160, 30), unproven: true }
    const [route] = routeLinks([shape('client', 100, 100, 160, 30), a], [
      { ...link('l', 'client', 'a', 'synchronous payment ledger writes retry retry', 'angled') },
    ]).values()
    const { w, h } = reachInto(route!.label!, evidenceZoneOf(a))
    expect(Math.min(w, h)).toBeLessThanOrEqual(0)
  })

  it('keeps words off the warning at a block whose type no pack defines', () => {
    const a = { ...shape('a', 520, 100, 160, 30), untyped: true }
    const [route] = routeLinks([shape('client', 100, 100, 160, 30), a], [
      { ...link('l', 'client', 'a', 'synchronous payment ledger writes retry retry', 'angled') },
    ]).values()
    const { w, h } = reachInto(route!.label!, evidenceZoneOf(a))
    expect(Math.min(w, h)).toBeLessThanOrEqual(0)
  })

  // The diagram's own questions reach the router: a block the review asks about keeps words off
  // its corner through routesOf, without any shape flag passed by hand.
  it('gives a questioned block’s corner its room through routesOf', () => {
    const m: Model = {
      version: 1,
      nodes: [node('a', 'service'), node('b', 'service')],
      edges: [{ ...edge('a', 'b'), label: 'synchronous payment ledger writes retry retry' }],
      layout: { a: { x: 100, y: 100, w: 160, h: 30 }, b: { x: 520, y: 100, w: 160, h: 30 } },
      dismissed: [],
      packs: [],
    }
    const [route] = routesOf(m, new Set(['a']), [], true).values()
    const { w, h } = reachInto(route!.label!, countZoneOf(shape('a', 100, 100, 160, 30)))
    expect(Math.min(w, h)).toBeLessThanOrEqual(0)
  })

  // Where the words fold to fit a narrow gap but no clear place comes of it, they stand beside the
  // line rather than under the count: the last-resort place keeps the corner's room too.
  it('keeps folded words that find no clear place of their own off the count at the corner', () => {
    const m: Model = {
      version: 1,
      nodes: [node('a', 'service'), node('b', 'service')],
      edges: [{ ...edge('a', 'b', { call: 'sync', timeoutMs: 3000, retries: 0, circuitBreaker: true }, 'ab'), label: 'payment ledger' }],
      layout: { a: { x: 100, y: 100, w: 200, h: 80 }, b: { x: 352, y: 44, w: 200, h: 80 } },
      dismissed: [],
      packs: [],
    }
    const [route] = routesOf(m, new Set(['a']), [core], true).values()
    const { w, h } = reachInto(route!.label!, countZoneOf(shape('a', 100, 100, 200, 80)))
    expect(Math.min(w, h)).toBeLessThanOrEqual(0)
  })

  it('keeps a folded label clear of both the count and the unrelated block below it', () => {
    const a = { ...shape('a', 100, 100, 200, 80), counted: true }
    const c = shape('c', 308, 136, 200, 80)
    const [route] = routeLinks([a, shape('b', 352, 44, 200, 80), c], [link('ab', 'a', 'b', 'payment ledger', 'smooth')]).values()
    expect(route!.lines.join(' ')).toBe('payment ledger')
    for (const obstacle of [countZoneOf(a), c]) {
      const { w, h } = reachInto(route!.label!, obstacle)
      expect(Math.min(w, h)).toBeLessThanOrEqual(0)
    }
  })
})
