import { describe, expect, it } from 'vitest'
import { mermaidSequenceOf, sequenceSvgOf } from './sequence.ts'
import { ordersBundle } from './example.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'

/**
 * The scenario drawn as lifelines, in a picture of its own. The sheet on screen and the exported
 * SVG are the same drawing, so what is said here is what either shows (spec 12).
 */

const drawing = (): Model =>
  model(
    [
      { ...node('svc1', 'service'), name: 'Checkout', opens: 'd2' },
      node('db1', 'database'),
      node('cache1', 'cache'),
    ],
    [edge('svc1', 'db1', {}, 'svc-db'), edge('svc1', 'cache1', {}, 'svc-cache')],
  )

const COLOURS = {
  canvas: '#ffffff',
  panel: '#fafafa',
  ink: '#111111',
  inkSoft: '#555555',
  linkWords: '#333333',
  line: '#999999',
  link: '#0b6a80',
  accent: '#0b6a80',
  accentSoft: '#e6f2f5',
  font: 'system-ui',
  groups: { region: '', zone: '', cluster: '', project: '', network: '', team: '', generic: '' },
}

/** The names the picture is drawn with, as the sheet works them out from what is kept in this browser. */
const names = { block: (id: string) => (id === 'svc1' ? 'Checkout' : id === 'db1' ? 'Orders DB' : 'Cache'), diagram: () => 'Checkout, in parts' }

describe('the scenario as a picture of lifelines', () => {
  it('gives each block the scenario touches a lifeline, named as the drawing names it', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        { id: 's1', type: 'message' as const, caption: 'Ask.', edge: 'svc-db' },
        { id: 's2', type: 'process' as const, caption: 'Peek.', nodes: ['cache1'] },
      ],
    }
    const svg = sequenceSvgOf(drawing(), flow, { look: 'light', scale: 1, names }, COLOURS)

    expect(svg).toContain('Checkout')
    expect(svg).toContain('Orders DB')
    expect(svg).toContain('Cache')
  })

  it('draws a step that waits for an answer as a full arrow, and one that sends as dashed', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        { id: 's1', type: 'message' as const, caption: 'The service asks.', edge: 'svc-db' },
        { id: 's2', type: 'response' as const, caption: 'The store answers.', edge: 'svc-db' },
      ],
    }
    const svg = sequenceSvgOf(drawing(), flow, { look: 'light', scale: 1, names }, COLOURS)

    // One dashed line for the send; the answer's line is whole.
    expect(svg.split('stroke-dasharray="6 4"')).toHaveLength(2)
    expect(svg).toContain('The service asks.')
    expect(svg).toContain('The store answers.')
    expect(svg).toContain('marker-end="url(#seq-head)"')
  })

  it('draws a step that names no connection as words across the blocks it names', () => {
    const flow = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'process' as const, caption: 'The gate lets them in.', nodes: ['db1'] }] }
    const svg = sequenceSvgOf(drawing(), flow, { look: 'light', scale: 1, names }, COLOURS)

    expect(svg).toContain('The gate lets them in.')
  })

  it('boxes the steps that play at the same time, each part said in its own box', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        {
          id: 's1',
          type: 'message' as const,
          caption: 'Both go on at once.',
          edge: 'svc-db',
          parallel: [{ id: 's2', type: 'message' as const, caption: 'The queue takes a copy.', edge: 'svc-cache' }],
        },
      ],
    }
    const svg = sequenceSvgOf(drawing(), flow, { look: 'light', scale: 1, names }, COLOURS)

    expect(svg).toContain('At the same time')
    expect(svg).not.toContain('AT THE SAME TIME')
    expect(svg).toContain('Both go on at once.')
    expect(svg).toContain('The queue takes a copy.')
  })

  it('marks a block down with a cross on its lifeline, from the step that marks it', () => {
    const flow = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'timeout' as const, caption: 'The call times out.', edge: 'svc-db', failedNodes: ['db1'] }] }
    const svg = sequenceSvgOf(drawing(), flow, { look: 'light', scale: 1, names }, COLOURS)

    expect(svg).toContain('class="seq-cross"')
  })

  it('draws a step that goes into another diagram as a box of its own, with the diagram for a name', () => {
    const flow = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'process' as const, caption: 'Inside.', nodes: ['svc1'], into: true }] }
    const svg = sequenceSvgOf(drawing(), flow, { look: 'light', scale: 1, names }, COLOURS)

    expect(svg).toContain('Checkout, in parts')
  })

  it('says where a variant goes its own way', () => {
    const flow = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'note' as const, caption: 'Start.' }] }
    const variant = {
      id: 'f2',
      name: 'What if?',
      base: 'f1',
      branchAfter: 's1',
      steps: [{ id: 's2', type: 'message' as const, caption: 'Instead.', edge: 'svc-db' }],
    }
    const svg = sequenceSvgOf({ ...drawing(), flows: [flow] }, variant, { look: 'light', scale: 1, names }, COLOURS)

    expect(svg).toContain('From here it goes its own way')
  })

  it('leaves a plain picture when the scenario has no steps', () => {
    const svg = sequenceSvgOf(drawing(), { id: 'f1', name: 'Nothing', steps: [] }, { look: 'light', scale: 1, names }, COLOURS)

    expect(svg.startsWith('<svg')).toBe(true)
  })
})

describe('the direction of an arrow', () => {
  it('points the way the step travels, back towards the caller when it is an answer', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        { id: 's1', type: 'message' as const, caption: 'The service asks.', edge: 'svc-db' },
        { id: 's2', type: 'response' as const, caption: 'The store answers.', edge: 'svc-db' },
      ],
    }
    const svg = sequenceSvgOf(drawing(), flow, { look: 'light', scale: 1, names }, COLOURS)

    // The ask runs left to right, the answer right to left; both carry the head at the end they travel to.
    const lines = svg.split('\n').filter((line) => line.includes('class="seq-line"'))
    expect(lines).toHaveLength(2)
    const [ask, answer] = lines.map((line) => line.match(/x1="([\d.]+)" y1="[\d.]+" x2="([\d.]+)"/)!.slice(1, 3).map(Number) as [number, number])
    expect(ask![0]).toBeLessThan(ask![1])
    expect(answer![0]).toBeGreaterThan(answer![1])
  })
})

describe('a cross-level sequence with diagram bands', () => {
  it('draws a band over each diagram’s lifelines in SVG and box groups in Mermaid for "A checkout, all the way down"', () => {
    const bundle = ordersBundle([core])
    const api = bundle.others[0]!
    const flow = bundle.model.flows!.find((f) => f.name === 'A checkout, all the way down')!
    const diagrams = new Map([
      [bundle.id, bundle.model],
      [api.id, api.model],
    ])
    const scope = { homeId: bundle.id, diagrams }
    const multiNames = {
      block: (id: string, diagramId?: string) => diagrams.get(diagramId ?? bundle.id)?.nodes.find((n) => n.id === id)?.name ?? id,
      diagram: (id: string) => (id === bundle.id ? bundle.name : id === api.id ? api.name : id),
    }

    const svg = sequenceSvgOf(bundle.model, flow, { look: 'light', scale: 1, names: multiNames, scope }, COLOURS)
    expect(svg).toContain('class="seq-band"')
    expect(svg).toContain('Orders system example')
    expect(svg).toContain('Orders API, inside')
    expect(svg).toContain('Checkout handler')
    expect(svg).toContain('Order writer')

    const mmd = mermaidSequenceOf(bundle.model, flow, multiNames, scope)
    expect(mmd).toContain('box transparent Orders system example')
    expect(mmd).toContain('box transparent Orders API, inside')
  })

  it('never reads a colour word at the front of a diagram name as the box colour', () => {
    const bundle = ordersBundle([core])
    const api = bundle.others[0]!
    const flow = bundle.model.flows!.find((f) => f.name === 'A checkout, all the way down')!
    const diagrams = new Map([
      [bundle.id, bundle.model],
      [api.id, api.model],
    ])
    const scope = { homeId: bundle.id, diagrams }
    const redNames = {
      block: (id: string, diagramId?: string) => diagrams.get(diagramId ?? bundle.id)?.nodes.find((n) => n.id === id)?.name ?? id,
      diagram: (id: string) => (id === bundle.id ? 'Red team services' : id === api.id ? api.name : id),
    }

    const mmd = mermaidSequenceOf(bundle.model, flow, redNames, scope)
    expect(mmd).toContain('box transparent Red team services')
    expect(mmd).not.toMatch(/^box Red /m)
  })
})
