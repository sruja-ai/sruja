import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { newSystem, storedDiagram } from './diagrams.ts'
import type { Saved } from './storage.ts'
import { isUntouchedSystem } from './untouchedSystem.ts'

const NOTHING: Saved = { version: 3, open: null, prefs: {}, diagrams: [], systems: {} }
const fresh = (saved = NOTHING, name?: string) => newSystem(saved, model([]).packs, name)

describe('an untouched system', () => {
  it('is the one a first visit starts with', () => {
    const { saved, diagram } = fresh()
    expect(isUntouchedSystem(diagram, saved)).toBe(true)
  })

  it('is a second blank one, numbered to tell it apart', () => {
    const { saved, system, diagram } = fresh(fresh().saved)
    expect(system.name).toBe('Untitled system (2)')
    expect(isUntouchedSystem(diagram, saved)).toBe(true)
  })

  it('is known by its diagram name alone where the browser keeps nothing', () => {
    const { diagram } = fresh()
    expect(isUntouchedSystem(diagram, NOTHING)).toBe(true)
    expect(isUntouchedSystem({ ...diagram, name: 'Untitled diagram' }, NOTHING)).toBe(true)
    expect(isUntouchedSystem({ ...diagram, name: 'Payments' }, NOTHING)).toBe(false)
  })

  it('is not one whose system or diagram has a name of its own', () => {
    const named = fresh(NOTHING, 'Payments')
    expect(isUntouchedSystem(named.diagram, named.saved)).toBe(false)
    const { saved, diagram } = fresh()
    expect(isUntouchedSystem({ ...diagram, name: 'Checkout' }, saved)).toBe(false)
  })

  it('is not one that holds another diagram', () => {
    const { saved, system, diagram } = fresh()
    const other = storedDiagram(model([]), null, { id: 'other', name: 'Other', systemId: system.id })
    expect(isUntouchedSystem(diagram, { ...saved, diagrams: [...saved.diagrams, other] })).toBe(false)
  })

  it.each<[string, Partial<Model>]>([
    ['a block', { nodes: [node('api', 'service')] }],
    ['a purpose', { overview: { purpose: 'Takes orders.' } }],
    ['an owner', { about: { owner: 'Payments team' } }],
    ['a level', { level: 'containers' }],
    ['a pack chosen', { packs: [...model([]).packs, { id: 'gcp-data-lake', version: '1.0.0' }] }],
  ])('is not one with %s in it', (_, written) => {
    const { saved, diagram } = fresh()
    expect(isUntouchedSystem({ ...diagram, model: { ...diagram.model, ...written } }, saved)).toBe(false)
  })

  it('is still one after what was written on it was all taken away', () => {
    const { saved, diagram } = fresh()
    expect(isUntouchedSystem({ ...diagram, model: { ...diagram.model, flows: [], comments: [], overview: {} } }, saved)).toBe(true)
  })
})
