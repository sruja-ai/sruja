import { describe, expect, it } from 'vitest'
import { mermaidSequenceOf } from './sequence.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'

/**
 * The scenario as a Mermaid sequenceDiagram, for anything that draws Mermaid. Nothing is lost but
 * its exact places: lifelines for the blocks, arrows for the steps, notes, and the steps that play
 * at the same time (spec 12).
 */

const drawing = (): Model =>
  model(
    [{ ...node('svc1', 'service'), name: 'Checkout', opens: 'd2' }, node('db1', 'database'), node('cache1', 'cache')],
    [edge('svc1', 'db1', {}, 'svc-db'), edge('svc1', 'cache1', {}, 'svc-cache')],
  )

describe('the scenario as Mermaid', () => {
  it('names the blocks as participants, in the order they first appear', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        { id: 's1', type: 'message' as const, caption: 'Ask.', edge: 'svc-db' },
        { id: 's2', type: 'process' as const, caption: 'Peek.', nodes: ['cache1'] },
      ],
    }
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('sequenceDiagram')
    expect(text).toContain('participant svc1 as Checkout')
    expect(text).toContain('participant db1 as db1')
    expect(text).toContain('participant cache1 as cache1')
    expect(text.indexOf('svc1')).toBeLessThan(text.indexOf('db1'))
    expect(text.indexOf('db1')).toBeLessThan(text.indexOf('cache1'))
  })

  it('draws a send as a dashed arrow and an answer as a full one', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        { id: 's1', type: 'message' as const, caption: 'The service asks.', edge: 'svc-db' },
        { id: 's2', type: 'response' as const, caption: 'The store answers.', edge: 'svc-db' },
      ],
    }
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('svc1-->>db1: The service asks.')
    expect(text).toContain('db1->>svc1: The store answers.')
  })

  it('says a step that names no connection over the blocks it names, and one that names none over all', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        { id: 's1', type: 'intro' as const, caption: 'Someone arrives.' },
        { id: 's2', type: 'message' as const, caption: 'The service asks.', edge: 'svc-db' },
        { id: 's3', type: 'process' as const, caption: 'The gate lets them in.', nodes: ['db1'] },
      ],
    }
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('Note over svc1,db1: Someone arrives.')
    expect(text).toContain('Note over db1: The gate lets them in.')
  })

  it('puts the steps that play at the same time in a par', () => {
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
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('par Both go on at once.')
    expect(text).toContain('and The queue takes a copy.')
    expect(text).toContain('svc1-->>db1: Both go on at once.')
    expect(text).toContain('svc1-->>cache1: The queue takes a copy.')
    expect(text.indexOf('par ')).toBeLessThan(text.indexOf('and '))
    expect(text.indexOf('and ')).toBeLessThan(text.indexOf('end'))
  })

  it('crosses a block out from the step that marks it down', () => {
    const flow = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'timeout' as const, caption: 'The call times out.', edge: 'svc-db', failedNodes: ['db1'] }] }
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('Note over db1: down')
  })

  it('says where a variant goes its own way', () => {
    const base = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'note' as const, caption: 'Start.' }] }
    const variant = {
      id: 'f2',
      name: 'What if?',
      base: 'f1',
      branchAfter: 's1',
      steps: [{ id: 's2', type: 'message' as const, caption: 'Instead.', edge: 'svc-db' }],
    }
    const text = mermaidSequenceOf({ ...drawing(), flows: [base] }, variant)

    expect(text).toContain('Note over svc1,db1: From here it goes its own way')
  })

  it('writes a caption nothing in Mermaid would read as its own', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        { id: 's1', type: 'message' as const, caption: 'Ask.', edge: 'svc-db' },
        { id: 's2', type: 'note' as const, caption: 'Waits; then "asked" twice\nand again' },
      ],
    }
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('Waits, then "asked" twice and again')
    expect(text).not.toContain('\nand again')
  })

  it('gives a block whose id Mermaid would misread a name of its own', () => {
    const awkward: Model = model([node('end', 'service')], [])
    const flow = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'process' as const, caption: 'Marked.', nodes: ['end'] }] }
    const text = mermaidSequenceOf(awkward, flow)

    expect(text).toContain('participant n0 as end')
    expect(text).toContain('Note over n0: Marked.')
  })
})

describe('crossing a block out in Mermaid', () => {
  it('says a block is down over its lifeline, since Mermaid draws no cross for a deactivation', () => {
    const flow = { id: 'f1', name: 'A request', steps: [{ id: 's1', type: 'timeout' as const, caption: 'The call times out.', edge: 'svc-db', failedNodes: ['db1'] }] }
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('Note over db1: down')
    expect(text).not.toContain('deactivate')
    expect(text).not.toContain('activate')
  })

  it('says a block down from a step that plays at the same time too', () => {
    const flow = {
      id: 'f1',
      name: 'A request',
      steps: [
        {
          id: 's1',
          type: 'message' as const,
          caption: 'Both go on at once.',
          edge: 'svc-db',
          parallel: [{ id: 's2', type: 'timeout' as const, caption: 'The cache stops.', edge: 'svc-cache', failedNodes: ['cache1'] }],
        },
      ],
    }
    const text = mermaidSequenceOf(drawing(), flow)

    expect(text).toContain('Note over cache1: down')
  })
})
