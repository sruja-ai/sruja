import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { EdgeProps } from '@xyflow/react'
import type { Route } from '../routing.ts'
import type { LinkFlowEdge } from '../toFlow.ts'

// Only what the edge asks of React Flow: the line itself, and how far out the view is, for the line that takes the pointer.
vi.mock('@xyflow/react', () => ({
  BaseEdge: ({ id, path, className }: { id: string; path: string; className?: string }) => <path id={id} d={path} className={className} />,
  useViewportStore: (selector: (state: { transform: [number, number, number] }) => unknown) => selector({ transform: [0, 0, 1] }),
}))

import { FlowEdge } from './FlowEdge.tsx'

/** A connection between two blocks with 80 between them, drawn with the lines its words were set on. */
const drawn = (lines: string[], whole: boolean) => {
  const route: Route = { d: 'M200 32L280 32', points: [{ x: 200, y: 32 }, { x: 280, y: 32 }], label: { x: 204, y: 32 - (9 * lines.length), w: 72, h: 18 * lines.length }, lines, whole, badge: null }
  const data: LinkFlowEdge['data'] = { call: 'async', line: 'smooth', label: 'WebSocket · streams', derived: true, route, questions: null }
  return renderToStaticMarkup(<FlowEdge {...({ id: 'ab', data, selected: false } as unknown as EdgeProps<LinkFlowEdge>)} />)
}

describe('the words on a connection, as the canvas draws them', () => {
  it('are one text where they are set on one line, with nothing said for a hover', () => {
    const html = drawn(['sends'], true)

    expect(html).toMatch(/<text text-anchor="middle" dominant-baseline="central">sends<\/text>/)
    expect(html).not.toContain('<title>')
  })

  it('are set one under the other where there are more lines, a line apart, the first lifted by half of what the others add', () => {
    expect(drawn(['WebSocket', 'streams'], true)).toMatch(/<text text-anchor="middle" dominant-baseline="central"><tspan x="0" dy="-9">WebSocket<\/tspan><tspan x="0" dy="18">streams<\/tspan><\/text>/)
    // Three lines: the first two lines' worth up, so that the middle of the three is on the line.
    const three = drawn(['SQL', 'reads and', 'writes'], true).match(/<tspan x="0" dy="(-?\d+)">/g)

    expect(three).toEqual(['<tspan x="0" dy="-18">', '<tspan x="0" dy="18">', '<tspan x="0" dy="18">'])
  })

  it('say the whole of them for a hover where the lines do not, and nothing where they do', () => {
    expect(drawn(['Web…', 'strea…'], false)).toContain('<title>WebSocket · streams</title>')
    expect(drawn(['WebSocket', 'streams'], true)).not.toContain('<title>')
  })

  // The box the words take up is what the pointer lands on, so the hover text is the whole group’s, or it is not shown. The
  // renderer that draws a page once lifts a title with changing words out of the picture, so where it stands is read from
  // the source, as the canvas’s other chrome is. In a browser it is inside the group.
  it('give the hover text to the group the pointer lands on', () => {
    const [edge] = Object.values(import.meta.glob<string>('./FlowEdge.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(edge).toMatch(/\{!whole && <title>\{data\.label\}<\/title>\}\s*(?:\{\/\*[\s\S]*?\*\/\s*\}\s*)?<rect className="link__words"/)
  })
})
