import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { chooseTool, connectClick } from './connectTool.ts'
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

describe('choosing the connect tool with something selected', () => {
  const select = (nodes: string[], edges: string[] = []) => useUi.setState({ selected: { nodes, edges } })

  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('n1', 'note')], [edge('svc1', 'db1', {}, 'e1')]))
    useUi.setState({ tool: 'select', linkFrom: null, toasts: [], selected: { nodes: [], edges: [] } })
  })

  it('starts the link from the one block selected', () => {
    select(['db1'])
    chooseTool('connect')

    expect(useUi.getState()).toMatchObject({ tool: 'connect', linkFrom: 'db1' })
    connectClick('svc1')
    expect(joins()).toEqual(['svc1->db1', 'db1->svc1'])
  })

  it('keeps the link when that block is then picked by hand, and gives it up on the press after', () => {
    select(['db1'])
    chooseTool('connect')

    connectClick('db1')
    expect(useUi.getState().linkFrom).toBe('db1')
    connectClick('db1')
    expect(useUi.getState().linkFrom).toBeNull()
  })

  it('gives up a link started by hand on the second press, after one that started from a selection', () => {
    select(['db1'])
    chooseTool('connect')
    connectClick('svc1')

    connectClick('db1')
    connectClick('db1')

    expect(useUi.getState().linkFrom).toBeNull()
  })

  it.each([
    ['nothing', [], []],
    ['several blocks', ['svc1', 'db1'], []],
    ['a connection', [], ['e1']],
    ['a block and a connection', ['db1'], ['e1']],
    ['a note', ['n1'], []],
  ])('asks for the first block with %s selected', (_what, nodes, edges) => {
    select(nodes, edges)
    chooseTool('connect')

    expect(useUi.getState()).toMatchObject({ tool: 'connect', linkFrom: null, toasts: [] })
  })

  it('keeps a link already started when the tool is chosen again', () => {
    chooseTool('connect')
    connectClick('svc1')
    select(['db1'])
    chooseTool('connect')

    expect(useUi.getState().linkFrom).toBe('svc1')
  })

  it('still keeps the link on the first press when the tool is chosen twice', () => {
    select(['db1'])
    chooseTool('connect')
    chooseTool('connect')

    connectClick('db1')
    expect(useUi.getState().linkFrom).toBe('db1')
    connectClick('svc1')
    expect(joins()).toEqual(['svc1->db1', 'db1->svc1'])
  })

  it('starts no link for another tool', () => {
    select(['db1'])
    chooseTool('hand')

    expect(useUi.getState()).toMatchObject({ tool: 'hand', linkFrom: null })
  })
})
