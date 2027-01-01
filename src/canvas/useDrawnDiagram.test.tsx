import { compareWith } from './comparisonMarks.ts'
import { previewDrawing } from './previewDrawing.ts'
import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDiagram } from '../state/store.ts'
import { useProposalPreview } from '../state/proposalPreview.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { revealTarget } from './focus.ts'
import { usePresentFocus } from './presentFocus.ts'
import { useDrawnDiagram } from './useDrawnDiagram.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

afterEach(() => {
  vi.unstubAllGlobals()
  useUi.setState(useUi.getInitialState(), true)
  useDiagram.setState(useDiagram.getInitialState(), true)
  useProposalPreview.setState(useProposalPreview.getInitialState(), true)
  usePresentFocus.getState().showFull(false)
})

const diagram = {
  ...model([node('api', 'service'), node('db', 'database'), { ...node('worker', 'service'), layer: 'background' }], [
    edge('api', 'db'),
    edge('worker', 'db'),
  ]),
}

function marks(drawing = diagram, zoomedOut = true) {
  useDiagram.setState({ model: drawing })
  // Zoomed out by default, where every highlight fades what is outside it, single-block focus included.
  let dimmed: { nodes: string[]; edges: string[] } | undefined
  function Diagram() {
    const { nodes, edges } = useDrawnDiagram(zoomedOut)
    dimmed = {
      nodes: nodes.filter((item) => item.className?.split(' ').includes('is-dimmed')).map((item) => item.id),
      edges: edges.filter((item) => item.className?.split(' ').includes('is-dimmed')).map((item) => item.id),
    }
    return null
  }
  renderToStaticMarkup(<Diagram />)
  return dimmed
}

it('dims unrelated items after a Review block jump and focuses neighbours on a regular single-block selection', () => {
  useUi.getState().select({ nodes: ['api'] }, { keepTab: true, fromReview: true })
  expect(marks()).toEqual({ nodes: ['db', 'worker'], edges: ['api->db', 'worker->db'] })
  useUi.getState().select({ nodes: ['api'] })
  expect(marks()).toEqual({ nodes: ['worker'], edges: ['worker->db'] })
  useUi.getState().select({})
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it.each([
  ['editing at working zoom', { viewOnly: false, zoomedOut: false }, false],
  ['editing while zoomed out', { viewOnly: false, zoomedOut: true }, true],
  ['only looking at working zoom', { viewOnly: true, zoomedOut: false }, true],
  ['only looking while zoomed out', { viewOnly: true, zoomedOut: true }, true],
])('accents the connections of a selected block, and fades the rest only where it should: %s', (_, { viewOnly, zoomedOut }, fades) => {
  useDiagram.setState({ model: diagram })
  useUi.setState({ viewOnly })
  useUi.getState().select({ nodes: ['api'] })
  let result: { dimmedNodes: string[]; dimmedEdges: string[]; neighbourNodes: string[]; neighbourEdges: string[]; blockFocused: boolean; fadedAround: string | null } | undefined
  function Diagram() {
    const { nodes, edges, blockFocused, fadedAround } = useDrawnDiagram(zoomedOut)
    result = {
      dimmedNodes: nodes.filter((item) => item.className?.split(' ').includes('is-dimmed')).map((item) => item.id),
      dimmedEdges: edges.filter((item) => item.className?.split(' ').includes('is-dimmed')).map((item) => item.id),
      neighbourNodes: nodes.filter((item) => item.className?.split(' ').includes('is-focus-neighbour')).map((item) => item.id),
      neighbourEdges: edges.filter((item) => item.className?.split(' ').includes('is-focus-neighbour')).map((item) => item.id),
      blockFocused,
      fadedAround,
    }
    return null
  }
  renderToStaticMarkup(<Diagram />)
  expect(result).toEqual({
    dimmedNodes: fades ? ['worker'] : [],
    dimmedEdges: fades ? ['worker->db'] : [],
    neighbourNodes: ['db'],
    neighbourEdges: ['api->db'],
    blockFocused: true,
    fadedAround: fades ? 'api' : null,
  })
})

it('names the block a Review jump fades the diagram around, and none for a connection or once cleared', () => {
  useDiagram.setState({ model: diagram })
  const fadedAround = () => {
    let around: string | null = null
    function Diagram() {
      around = useDrawnDiagram().fadedAround
      return null
    }
    renderToStaticMarkup(<Diagram />)
    return around
  }
  // Editing at working zoom, where an ordinary click fades nothing.
  useUi.getState().select({ nodes: ['api'] }, { keepTab: true, fromReview: true })
  expect(fadedAround()).toBe('api')
  useUi.getState().select({ edges: ['api->db'] }, { keepTab: true, fromReview: true })
  expect(fadedAround()).toBeNull()
  useUi.getState().select({})
  expect(fadedAround()).toBeNull()
})

it('ends single-block focus when several blocks are selected', () => {
  useUi.getState().select({ nodes: ['api', 'worker'] })
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('disables single-block focus while connecting, presenting, recording, or selecting notes and unlinked groups', () => {
  const withNoteAndGroup = {
    ...diagram,
    nodes: [
      ...diagram.nodes,
      { ...node('n1', 'note'), name: 'A note' },
      { ...node('g1', 'group'), name: 'A group' },
    ],
  }
  useUi.getState().select({ nodes: ['n1'] })
  expect(marks(withNoteAndGroup)).toEqual({ nodes: [], edges: [] })

  useUi.getState().select({ nodes: ['g1'] })
  expect(marks(withNoteAndGroup)).toEqual({ nodes: [], edges: [] })

  useUi.getState().select({ nodes: ['api'] })
  useUi.setState({ tool: 'connect' })
  expect(marks()).toEqual({ nodes: [], edges: [] })

  useUi.setState({ tool: 'select', linkFrom: 'api' })
  expect(marks()).toEqual({ nodes: [], edges: [] })

  useUi.setState({ linkFrom: null, recording: true })
  expect(marks()).toEqual({ nodes: [], edges: [] })

  useUi.setState({ recording: false, presenting: { flowId: 'flow', index: 0, away: null } })
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('lets layer focus and comparison win over single-block focus', () => {
  useUi.getState().select({ nodes: ['api'] })
  useUi.getState().setLayerFocus('background')
  expect(marks()).toEqual({ nodes: ['api', 'db'], edges: ['api->db', 'worker->db'] })

  useUi.getState().setLayerFocus(null)
  useUi.getState().setComparisonShown(otherDesign)
  expect(marks()).toEqual({ nodes: ['api'], edges: ['api->db'] })
})

it('keeps the Review connection and both endpoints at full strength until selection is cleared', () => {
  let fadedConnection: string | null = null
  function Diagram() {
    fadedConnection = useDrawnDiagram().fadedConnection
    return null
  }
  useUi.getState().select({ edges: ['api->db'] }, { keepTab: true, fromReview: true })
  expect(marks()).toEqual({ nodes: ['worker'], edges: ['worker->db'] })
  renderToStaticMarkup(<Diagram />)
  expect(fadedConnection).toBe('api->db')
  useUi.getState().select({})
  expect(marks()).toEqual({ nodes: [], edges: [] })
  renderToStaticMarkup(<Diagram />)
  expect(fadedConnection).toBeNull()
})

it.each(['projector', 'forced-colors', 'prefers-contrast'] as const)(
  'restores full contrast after a Review jump from a highlighted layer in %s',
  (setting) => {
    if (setting === 'projector') useUi.getState().setTheme('projector')
    else vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query.includes(setting) }) })
    useUi.getState().setLayerFocus('background')
    expect(marks()).toEqual({ nodes: ['api', 'db'], edges: ['api->db', 'worker->db'] })

    useUi.getState().select({ nodes: ['api'] }, { keepTab: true, fromReview: true })
    expect(marks()).toEqual({ nodes: [], edges: [] })
    expect(useUi.getState().layerFocus).toBeNull()
  },
)

it('replaces a retained step preview on a Review jump and preserves active playback', () => {
  const drawing = {
    ...diagram,
    flows: [{ id: 'flow', name: 'Run worker', steps: [{ id: 'step', type: 'message' as const, caption: 'Save work', edge: 'worker->db' }] }],
  }
  useUi.getState().setFlow('flow')
  useUi.getState().setStep('step')
  expect(marks(drawing)).toEqual({ nodes: ['api'], edges: ['api->db'] })

  useUi.getState().select({ edges: ['api->db'] }, { keepTab: true, fromReview: true })
  expect(marks(drawing)).toEqual({ nodes: ['worker'], edges: ['worker->db'] })
  expect(useUi.getState().stepId).toBeNull()

  const presenting = { flowId: 'flow', index: 0, away: null }
  useUi.getState().setPresenting(presenting)
  useUi.getState().setStep('step')
  useUi.getState().select({ edges: ['api->db'] }, { keepTab: true, fromReview: true })
  // While the talk plays the step, the canvas keeps what it lights and takes the rest off, whatever the Review points at.
  const onCanvas = () => {
    let seen: { nodes: string[]; edges: string[] } | undefined
    function Probe() {
      const { nodes, edges } = useDrawnDiagram()
      seen = { nodes: nodes.map((item) => item.id), edges: edges.map((item) => item.id) }
      return null
    }
    useDiagram.setState({ model: drawing })
    renderToStaticMarkup(<Probe />)
    return seen!
  }
  expect(onCanvas()).toEqual({ nodes: ['db', 'worker'], edges: ['worker->db'] })
  expect(useUi.getState()).toMatchObject({ presenting, stepId: 'step' })
})

it('reveals an offscreen Review target without animating the camera in reduced motion', () => {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === '.react-flow' ? { clientWidth: 100, clientHeight: 100 } : null,
  })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }))
  const fitView = vi.fn()
  const flow = {
    getNodesBounds: () => ({ x: 200, y: 0, width: 100, height: 64 }),
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    getZoom: () => 1,
    fitView,
  } as unknown as ReactFlowInstance

  revealTarget('api', flow, model([node('api', 'service')]), { fromReview: true })

  expect(fitView).toHaveBeenCalledWith(expect.objectContaining({ nodes: [{ id: 'api' }], duration: 0 }))
})

const withoutWorker = { ...diagram, nodes: diagram.nodes.filter((own) => own.id !== 'worker'), edges: [diagram.edges[0]!] }
const otherDesign = {
  otherId: 'other',
  otherName: 'Other',
  marksFor: compareWith({ model: withoutWorker, packs: useDiagram.getInitialState().packs }),
}

function differenceClasses(drawing = diagram) {
  useDiagram.setState({ model: drawing })
  let found: string[] = []
  function Diagram() {
    const { nodes, edges } = useDrawnDiagram()
    found = [...nodes, ...edges].filter((item) => item.className?.includes('is-only-here')).map((item) => item.id)
    return null
  }
  renderToStaticMarkup(<Diagram />)
  return found
}

it('marks what is only in this design and dims what is the same in both', () => {
  useUi.getState().setComparisonShown(otherDesign)
  expect(differenceClasses()).toEqual(['worker', 'worker->db'])
  expect(marks()).toEqual({ nodes: ['api'], edges: ['api->db'] })
  useUi.getState().setComparisonShown(null)
  expect(differenceClasses()).toEqual([])
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('updates marks after editing the open design without reopening Compare', () => {
  useUi.getState().setComparisonShown(otherDesign)
  expect(differenceClasses()).toEqual(['worker', 'worker->db'])
  expect(differenceClasses(withoutWorker)).toEqual([])
  expect(differenceClasses()).toEqual(['worker', 'worker->db'])
})

it.each(['projector', 'forced-colors', 'prefers-contrast'] as const)('keeps the outlines of a comparison and dims nothing in %s', (setting) => {
  if (setting === 'projector') useUi.getState().setTheme('projector')
  else vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query.includes(setting) }) })
  useUi.getState().setComparisonShown(otherDesign)
  expect(differenceClasses()).toEqual(['worker', 'worker->db'])
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('shows no comparison to an audience or while a scenario is recorded', () => {
  useUi.getState().setComparisonShown(otherDesign)
  useUi.setState({ recording: true })
  expect(differenceClasses()).toEqual([])
  useUi.setState({ recording: false, presenting: { flowId: 'flow', index: 0, away: null } })
  expect(differenceClasses()).toEqual([])
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('leaves the word unspecified off the lines while presenting, and keeps written labels', () => {
  const unspecified = { interaction: 'unspecified' as const }
  const drawing = {
    ...model([node('api', 'service'), node('db', 'database'), node('mail', 'service')], [{ ...edge('api', 'db', unspecified), label: 'receipts' }, edge('api', 'mail', unspecified)]),
    // The step lights the mail block too, so both of its connections stay on the canvas while it plays.
    flows: [{ id: 'flow', name: 'Order', steps: [{ id: 'step', type: 'message' as const, caption: 'Save', edge: 'api->db', nodes: ['mail'] }] }],
  }
  const wordsDrawn = () => {
    useDiagram.setState({ model: drawing })
    let said: string[] = []
    function Diagram() {
      said = useDrawnDiagram().edges.flatMap((item) => item.data?.route?.label ? item.data.route.lines : [])
      return null
    }
    renderToStaticMarkup(<Diagram />)
    return said
  }
  expect(wordsDrawn()).toEqual(['receipts'])
  useUi.getState().showReview()
  expect(wordsDrawn()).toEqual(['receipts', 'unspecified'])
  useUi.setState({ presenting: { flowId: 'flow', index: 0, away: null } })
  expect(wordsDrawn()).toEqual(['receipts'])
})

it('limits badges to design questions without dropping evidence from the review', async () => {
  const evidence = { '': { origin: 'inferred' as const } }
  const mapped = model(
    [{ ...node('api', 'service'), evidence }, node('db', 'database')],
    [{ ...edge('api', 'db', { call: 'sync', timeoutMs: 2000 }), evidence }],
  )
  await useDiagram.getState().open(mapped)
  const findings = useDiagram.getState().findings
  expect(findings.filter(item => item.ruleId === 'core-unconfirmed-evidence')).toHaveLength(2)
  function CanvasLabels() {
    const { nodes, edges } = useDrawnDiagram()
    return <>{nodes[0]?.ariaLabel} / {edges[0]?.ariaLabel}</>
  }
  const clean = renderToStaticMarkup(<CanvasLabels />)
  expect(clean).not.toMatch(/default|instance|open question/)
  useUi.getState().showReview()
  const designCount = findings.filter(item => item.targetId === 'api' && item.ruleId !== 'core-unconfirmed-evidence').length
  expect(designCount).toBeGreaterThan(0)
  const [block, link] = renderToStaticMarkup(<CanvasLabels />).split(' / ')
  expect(block).toContain(designCount + ' open question')
  expect(link).not.toContain('open question')
  expect(useDiagram.getState().findings).toBe(findings)
})

it('expands cutAround to include checked nodes while a proposal preview delta is active', () => {
  useDiagram.setState({ model: diagram })
  const readBounds = () => {
    let bounds: ReturnType<typeof useDrawnDiagram>['cutAround']
    function Probe() {
      bounds = useDrawnDiagram().cutAround
      return null
    }
    renderToStaticMarkup(<Probe />)
    return bounds
  }
  const baseBounds = readBounds()!
  const checked = {
    ...diagram,
    nodes: [...diagram.nodes, node('far', 'queue')],
    layout: { ...diagram.layout, far: { x: 1400, y: 900, w: 200, h: 64 } },
  }
  useProposalPreview.getState().show(previewDrawing({ addedNodes: ['far'], removedNodes: [], addedEdges: [], removedEdges: [], retargeted: [] }, checked))
  const previewBounds = readBounds()!
  expect(previewBounds.x + previewBounds.w).toBeGreaterThanOrEqual(1600)
  expect(previewBounds.y + previewBounds.h).toBeGreaterThanOrEqual(964)
  expect(previewBounds.w).toBeGreaterThan(baseBounds.w)
})

describe('the part of the diagram a talk keeps on the canvas', () => {
  /** The trap drawing with a scenario whose step joins the API to the database. */
  const focused = {
    ...diagram,
    flows: [{ id: 'flow', name: 'Save', steps: [{ id: 'step', type: 'message' as const, caption: 'Save work', edge: 'api->db' }] }],
  }

  function drawn() {
    let seen: { nodes: string[]; edges: string[] } | undefined
    function Diagram() {
      const { nodes, edges } = useDrawnDiagram()
      seen = { nodes: nodes.map((item) => item.id), edges: edges.map((item) => item.id) }
      return null
    }
    useDiagram.setState({ model: focused })
    renderToStaticMarkup(<Diagram />)
    return seen!
  }

  it('keeps what a step lights on the canvas and takes the rest of the architecture off', () => {
    useUi.setState({ presenting: { flowId: 'flow', index: 0, away: null } })
    expect(drawn()).toEqual({ nodes: ['api', 'db'], edges: ['api->db'] })
  })

  it('puts the whole architecture back while the presenter asks for it', () => {
    useUi.setState({ presenting: { flowId: 'flow', index: 0, away: null } })
    usePresentFocus.getState().showFull(true)
    expect(drawn()).toEqual({ nodes: ['api', 'db', 'worker'], edges: ['api->db', 'worker->db'] })
  })

  it('takes nothing off the canvas for a step that shows the whole diagram', () => {
    // Past the last step the whole diagram is shown, and so at the talk's end.
    useUi.setState({ presenting: { flowId: 'flow', index: 1, away: null } })
    expect(drawn()).toEqual({ nodes: ['api', 'db', 'worker'], edges: ['api->db', 'worker->db'] })
  })

  it('draws the whole diagram while nothing is on show, as ever', () => {
    expect(drawn()).toEqual({ nodes: ['api', 'db', 'worker'], edges: ['api->db', 'worker->db'] })
  })
})
