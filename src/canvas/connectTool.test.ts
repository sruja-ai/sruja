import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { connectClick } from './connectTool.ts'
import { TOOL_KEYS } from './toolKeys.ts'

/** The tool a letter chooses with Shift, as the keyboard chooses it. */
const toolOf = (letter: string) => {
  const tool = TOOL_KEYS[letter]
  if (!tool) throw new Error(`No tool is chosen with the letter "${letter}".`)
  return tool
}

const joins = () => useDiagram.getState().model.edges.map((edge) => `${edge.from}->${edge.to}`)

describe('joining two blocks with a click on each', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    // The service already calls the database. The cache is joined to one of them.
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache'), node('n1', 'note')], [edge('svc1', 'db1')]))
    useUi.setState({ tool: 'select', linkFrom: null, toasts: [] })
  })

  it('starts the link on the first block and joins the second to it', () => {
    useUi.getState().setTool(toolOf('l'))

    connectClick('svc1')
    // The first click only says where the link starts.
    expect(useUi.getState().linkFrom).toBe('svc1')
    expect(joins()).toEqual(['svc1->db1'])

    connectClick('c1')
    expect(joins()).toEqual(['svc1->db1', 'svc1->c1'])
    expect(useUi.getState().linkFrom).toBeNull()
  })

  it('runs the link from the block clicked first to the one clicked second', () => {
    useUi.getState().setTool(toolOf('l'))

    connectClick('c1')
    connectClick('svc1')

    expect(joins()).toEqual(['svc1->db1', 'c1->svc1'])
  })

  it('gives the link up when the second click is on the same block, and joins nothing', () => {
    useUi.getState().setTool(toolOf('l'))

    connectClick('svc1')
    connectClick('svc1')

    expect(useUi.getState().linkFrom).toBeNull()
    expect(joins()).toEqual(['svc1->db1'])
  })

  it('gives the link up on a note, and says why', () => {
    useUi.getState().setTool(toolOf('l'))

    connectClick('svc1')
    connectClick('n1')

    expect(useUi.getState().linkFrom).toBeNull()
    expect(joins()).toEqual(['svc1->db1'])
    expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual(['A note is only words beside the diagram. Nothing joins to it.'])
  })
})
