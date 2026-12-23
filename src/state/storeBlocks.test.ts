import { beforeEach, describe, expect, it } from 'vitest'
import type { BlockLibrary } from '../model/blockLibrary.ts'
import { model } from '../testing/fixtures.ts'
import { createInitialState, useDiagram } from './store.ts'

const library: BlockLibrary = { schemaVersion: 1, id: 'acme', name: 'Acme', version: '1.0.0', blocks: [{ type: 'payments', label: 'Payments', colour: '#4F6BED', category: 'Acme', extends: 'service' }] }

describe('adding a block library to the open diagram', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
  })

  it('makes the types available and is taken back with one undo', () => {
    const before = useDiagram.getState().model

    expect(useDiagram.getState().addBlockLibrary(library)).toBeNull()
    expect(useDiagram.getState().packs.flatMap((pack) => pack.palette ?? []).some((entry) => entry.type === 'payments')).toBe(true)

    useDiagram.getState().undo()
    expect(useDiagram.getState().model).toEqual(before)
  })

  it('returns the reason and leaves the diagram alone when a type is in conflict', () => {
    useDiagram.getState().defineBlockType({ ...library.blocks[0]!, colour: '#000000' })
    const before = useDiagram.getState().model

    expect(useDiagram.getState().addBlockLibrary(library)).toContain('in conflict')
    expect(useDiagram.getState().model).toBe(before)
  })
})
