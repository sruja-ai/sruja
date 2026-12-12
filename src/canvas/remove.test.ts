import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { requestRemoval } from './remove.ts'

/* A group with a database inside it, and a service outside. */
beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ removing: null })
  const diagram = useDiagram.getState()
  diagram.addBlock('group', { x: 200, y: 100 })
  diagram.addBlock('database', { x: 300, y: 200 })
  diagram.addBlock('service', { x: 0, y: 0 })
})

const ids = () => useDiagram.getState().model.nodes.map((block) => block.id)

describe('requestRemoval', () => {
  it('removes at once when nothing named is a group with blocks inside it', () => {
    requestRemoval(['svc1'], [])

    expect(ids()).toEqual(['grp1', 'db1'])
    expect(useUi.getState().removing).toBeNull()
  })

  it('asks about a group with blocks inside it before anything is removed, and changes nothing until then', () => {
    requestRemoval(['grp1'], ['e1'])

    expect(useUi.getState().removing).toEqual({ nodes: ['grp1'], edges: ['e1'] })
    expect(ids()).toEqual(['grp1', 'db1', 'svc1'])
  })

  it('does not ask about a group that is empty', () => {
    useDiagram.getState().addBlock('group', { x: 1200, y: 1000 })

    requestRemoval(['grp2'], [])

    expect(ids()).toEqual(['grp1', 'db1', 'svc1'])
    expect(useUi.getState().removing).toBeNull()
  })

  it('asks when such a group is one of several things named', () => {
    requestRemoval(['svc1', 'grp1', 'db1'], [])

    expect(useUi.getState().removing).toEqual({ nodes: ['svc1', 'grp1', 'db1'], edges: [] })
  })
})
