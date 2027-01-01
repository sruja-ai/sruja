import { edge, model, node } from '../testing/fixtures.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { OUTLINE_SOURCE } from '../model/evidence.ts'
import type { Model } from '../model/types.ts'
import { PlanCanvasFields } from './PlanCanvasFields.tsx'

function draw() {
  const model: Model = {
    ...emptyModel(),
    nodes: [
      { id: 'svc', type: 'service', name: 'Accounts', locked: true, props: {}, evidence: { '': { origin: 'inferred', tool: OUTLINE_SOURCE } } },
      { id: 'q', type: 'queue', name: 'Work', props: {} },
      { id: 'n', type: 'note', name: 'Discuss', props: {} },
    ],
    edges: [{ id: 'e', from: 'svc', to: 'q', label: 'Invoices', props: { call: 'async' } }],
  }
  const change = vi.fn()
  return { model, change, render: (id: string) => renderToStaticMarkup(<PlanCanvasFields model={model} id={id} change={change} />) }
}

describe('plan canvas fields', () => {
  it('keeps a locked block editable without recording suggested values as facts', () => {
    const { model, change, render } = draw()
    const html = render('svc')
    expect(html).toContain('Block name')
    expect(html).toContain('Block notes')
    expect(html).toContain('Lock in place')
    expect(html).toContain('Unknown. The control shows the suggested default.')
    expect(model.nodes[0]!.props).toEqual({})
    expect(change).not.toHaveBeenCalled()
  })

  it('offers existing connection settings without connecting to notes or rewriting legacy interactions', () => {
    const { model, change, render } = draw()
    const html = render('e')
    expect(html).toContain('Connection label')
    expect(html).toContain('Invoices')
    expect(html).toContain('Settings')
    expect(html).not.toContain('Discuss')
    expect(model.edges[0]!.props).toEqual({ call: 'async' })
    expect(change).not.toHaveBeenCalled()
  })

  it('shows only text and positioning on a note, and clears stale selections', () => {
    const { render } = draw()
    const note = render('n')
    expect(note).toContain('Note text')
    expect(note).not.toContain('Settings')
    expect(render('unknown')).toBe('')
  })
})

it('protects review records when changing an account connection and excludes duplicate destinations', () => {
  const drawing = model(['a', 'b', 'c'].map(id => node(id, 'service')), [
    edge('a', 'b', {}, 'e'), edge('a', 'c', {}, 'other'),
  ])
  const fields = () => renderToStaticMarkup(<PlanCanvasFields model={drawing} id="e" change={() => {}} />)
  expect(fields()).toMatch(/<option[^>]*value="c"[^>]*disabled/)
  drawing.dismissed = ['core-no-timeout:e']
  expect(fields()).toMatch(/name="plan-connection-to" disabled/)
  expect(fields()).toContain('Resolve it before changing its endpoints')
})
