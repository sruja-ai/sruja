import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model, Step } from '../model/types.ts'
import { stepContextOf } from './stepContext.ts'

const world = (over: Partial<Model> = {}): Model => ({
  ...model(
    [
      { ...node('client', 'client'), name: 'Storefront', about: { owner: 'Web team', docs: 'https://docs.example.com/app' } },
      { ...node('svc1', 'service'), name: 'Orders API', about: { owner: 'Checkout team' } },
    ],
    [edge('client', 'svc1', { interaction: 'call', call: 'sync' })],
  ),
  decisions: [{ id: 'd1', target: 'svc1', statement: 'Calls wait; the peak is small.', status: 'accepted' }],
  ...over,
})

describe('stepContextOf (roadmap #176)', () => {
  it('says who owns what the step lights, and points at their docs, without a second document', () => {
    const step: Step = { id: 's1', type: 'message', caption: 'The app asks the API.', edge: 'client->svc1', nodes: ['svc1'] }

    const said = stepContextOf(world(), step)

    expect(said.join(' | ')).toContain('Web team')
    expect(said.join(' | ')).toContain('Checkout team')
    expect(said.join(' | ')).toContain('docs.example.com/app')
  })

  it('carries the decisions kept beside the blocks the step lights', () => {
    const step: Step = { id: 's1', type: 'process', caption: 'The API decides.', nodes: ['svc1'] }

    const said = stepContextOf(world(), step)

    expect(said.join(' | ')).toContain('Calls wait; the peak is small.')
  })

  it('names what is out of action in the step, so a failure branch reads as one', () => {
    const step: Step = { id: 's1', type: 'timeout', caption: 'The API never answers.', failedNodes: ['svc1'] }

    const said = stepContextOf(world(), step)

    expect(said.join(' ')).toContain('Out of action')
    expect(said.join(' ')).toContain('Orders API')
  })

  it('says nothing where nothing is known: no owners, no links, no decisions, no marks', () => {
    const bare = model([node('svc1', 'service'), node('db1', 'database')])
    const step: Step = { id: 's1', type: 'process', caption: 'Something happens.', nodes: ['svc1', 'nobody'] }

    expect(stepContextOf(bare, step)).toEqual([])
    expect(stepContextOf(world(), { id: 's2', type: 'note', caption: 'Just words.' })).toEqual([])
  })

  it('a link that would not open is left out, whatever it says', () => {
    const unsafe = world()
    unsafe.nodes = unsafe.nodes.map((one) => (one.id === 'client' ? { ...one, about: { docs: 'javascript:alert(1)' } } : one))
    const step: Step = { id: 's1', type: 'message', caption: 'The app asks.', nodes: ['client'] }

    const said = stepContextOf(unsafe, step)

    expect(said.join(' ')).not.toContain('javascript:')
  })
})

describe('the context beside a presented step (roadmap #176)', () => {
  it('is read from the drawing under the caption, with keyboard navigation as it stands', () => {
    const [source] = Object.values(import.meta.glob<string>('./../panels/PresentBar.tsx', { eager: true, query: '?raw', import: 'default' }))
    const said = source ?? ''

    expect(said).toContain('stepContextOf')
    expect(said).toContain('present__context')
    // The talk is driven by the existing next-and-back controls; nothing new is required to follow it.
    expect(said).toContain('stepPresentation(')
  })
})
