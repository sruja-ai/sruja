import { describe, expect, it } from 'vitest'
import { LINK_GAP, linkInProgress, routeLinks, spreadOut } from './routing.ts'
import type { Link, Shape } from './routing.ts'
import { textWidth } from '../model/text.ts'
import type { LineStyle } from '../model/types.ts'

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
})

describe('linkInProgress', () => {
  it('leaves from the nearest edge towards the pointer and turns the way a finished connection does', () => {
    expect(linkInProgress({ x: 0, y: 0, w: 200, h: 64 }, { x: 400, y: 100 })).toBe('M200 52L286 52Q300 52 300 66L300 86Q300 100 314 100L400 100')
  })

  it('is one line when the pointer is straight out from the block', () => {
    expect(linkInProgress({ x: 0, y: 0, w: 200, h: 64 }, { x: 400, y: 40 })).toBe('M200 40L400 40')
  })
})
