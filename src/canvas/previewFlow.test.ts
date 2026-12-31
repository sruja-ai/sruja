import { beforeAll, describe, expect, it } from 'vitest'
import { loadReportingReroute, reportingRerouteProposal } from '../io/exampleProposal.ts'
import { applyPatch } from '../io/proposal.ts'
import { placeAdditions } from '../io/proposalPlacement.ts'
import { rectOf } from '../model/groups.ts'
import { NOTE_TYPE } from '../model/notes.ts'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Finding } from '../rules/types.ts'
import { CORNER, pieces } from './routeGeometry.ts'
import { badgeReachesOf, LINK_GAP, routesOf } from './routing.ts'
import { previewDelta } from './previewDelta.ts'
import type { PreviewDelta } from './previewDelta.ts'
import { previewUnsupported, withPreviewFlow } from './previewFlow.ts'
import { toFlowEdges, toFlowNodes } from './toFlow.ts'
import type { LinkFlowEdge } from './toFlow.ts'

/*
 * While a proposal is previewed, the canvas draws its delta beside the drawing: what Accept would add as ghosts that
 * take no pointer, what it would take away kept but marked. The shipped "Reporting reroute" example is the case: its
 * proposal adds the Payment events queue and two connections through it, and takes away Reporting's read of the
 * Payments database. The same reroute written as an update of the connection's `from` is drawn as two routes.
 */

const NONE: ReadonlySet<string> = new Set()
const packs: readonly PackManifest[] = [core]

/** The diagram as the canvas draws it, with nothing picked out. */
const drawnFrom = (diagram: Model) => ({ nodes: toFlowNodes(diagram, NONE, [], {}, packs), edges: toFlowEdges(diagram, NONE, {}, routesOf(diagram, NONE, packs)) })

type Box = { x: number; y: number; w: number; h: number }

/** The side of a block's box nearest a point, from the router's own geometry: the side a line leaves or arrives by. */
function sideNearest(box: Box, point: { x: number; y: number }): string {
  return Object.entries({ left: Math.abs(point.x - box.x), right: Math.abs(point.x - box.x - box.w), top: Math.abs(point.y - box.y), bottom: Math.abs(point.y - box.y - box.h) })
    .toSorted((one, other) => one[1] - other[1])[0]![0]
}

const within = (box: Box, point: { x: number; y: number }) => point.x >= box.x - 1 && point.x <= box.x + box.w + 1 && point.y >= box.y - 1 && point.y <= box.y + box.h + 1

/** What a connection carries. One the diagram draws always carries it; the canvas library's type leaves it optional. */
function carried(edge: LinkFlowEdge): NonNullable<LinkFlowEdge['data']> {
  if (!edge.data) throw new Error(`The connection ${edge.id} carries nothing`)
  return edge.data
}

/** The points of a connection's line, from the first, where it leaves its block. */
function line(edge: LinkFlowEdge): { x: number; y: number }[] {
  const route = carried(edge).route
  if (!route) throw new Error(`The connection ${edge.id} has no line`)
  return route.points
}

describe('the drawing with a previewed proposal', () => {
  let base: Model
  let checked: Model
  let delta: PreviewDelta
  let retargetChecked: Model
  let retargetDelta: PreviewDelta
  beforeAll(async () => {
    base = await loadReportingReroute()
    // The draft as the review checks it: built, placed on clear ground (proposedChange.ts does this before validating), then applied.
    checked = placeAdditions(base, applyPatch(base, reportingRerouteProposal.patch))
    delta = previewDelta(base, checked)
    retargetChecked = placeAdditions(base, applyPatch(base, { patchVersion: 1, operations: [
      { target: 'block', op: 'add', value: { id: 'q-payments', type: 'queue', name: 'Payment events' } },
      { target: 'connection', op: 'update', id: 'e-reporting-reads', changes: { from: 'q-payments' } },
    ] }))
    retargetDelta = previewDelta(base, retargetChecked)
  })

  it('ghost nodes cannot be dragged, selected or focused, carry preview: added, and carry their ghost node and layout', () => {
    const ghost = withPreviewFlow([], [], delta, checked, base, packs, NONE).nodes.find((candidate) => candidate.id === 'q-payments')
    expect(ghost).toBeDefined()
    expect(ghost?.draggable).toBe(false)
    expect(ghost?.selectable).toBe(false)
    expect(ghost?.focusable).toBe(false)
    expect(ghost?.data.preview).toBe('added')
    expect(ghost?.type === 'block' && ghost.data.ghost).toEqual({
      node: checked.nodes.find((candidate) => candidate.id === 'q-payments'),
      layout: checked.layout['q-payments'],
    })
    // The node itself takes no pointer, whatever is drawn inside it.
    expect(ghost?.style?.pointerEvents).toBe('none')
    expect(ghost?.style?.width).toBe(checked.layout['q-payments']?.w)
    // It stands where the checked draft put it, at its size.
    expect(ghost?.position).toEqual({ x: checked.layout['q-payments']?.x, y: checked.layout['q-payments']?.y })
    expect(ghost?.width).toBe(checked.layout['q-payments']?.w)
  })

  it('a removed element keeps its flow node and edge, marked preview: removed', () => {
    const gone = applyPatch(base, { patchVersion: 1, operations: [
      { target: 'connection', op: 'remove', id: 'e-reporting-reads' },
      { target: 'block', op: 'remove', id: 'svc-reporting' },
    ] })
    const real = drawnFrom(base)
    const drawn = withPreviewFlow(real.nodes, real.edges, previewDelta(base, gone), gone, base, packs, NONE)

    // The block and its connection are still on the canvas, by the same ids, and say they would go.
    const block = drawn.nodes.find((candidate) => candidate.id === 'svc-reporting')
    const connection = drawn.edges.find((candidate) => candidate.id === 'e-reporting-reads')
    expect(block?.data.preview).toBe('removed')
    expect(connection && carried(connection).preview).toBe('removed')
    expect(block?.position).toEqual(real.nodes.find((candidate) => candidate.id === 'svc-reporting')?.position)
    expect(connection?.source).toBe('svc-reporting')
    // Nothing else is marked, and what stays is dragged as before.
    expect(drawn.nodes.filter((candidate) => candidate.data.preview !== undefined).map((candidate) => candidate.id)).toEqual(['svc-reporting'])
    expect(drawn.edges.filter((candidate) => carried(candidate).preview !== undefined).map((candidate) => candidate.id)).toEqual(['e-reporting-reads'])
    expect(drawn.nodes.find((candidate) => candidate.id === 'svc-payments')).toBe(real.nodes.find((candidate) => candidate.id === 'svc-payments'))
  })

  it('a retargeted connection is drawn twice with distinct ids: the old route removed, the new route added', () => {
    const edges = withPreviewFlow([], [], retargetDelta, retargetChecked, base, packs, NONE).edges
    expect(edges.map((edge) => [edge.id, carried(edge).preview])).toEqual([
      ['e-reporting-reads', 'removed'],
      ['e-reporting-reads::proposed', 'added'],
    ])
  })

  it('a retargeted connection builds the clone from the checked edge rather than copying stale base data', () => {
    const real = drawnFrom(base)
    const existing = toFlowEdges(base, NONE, {}, routesOf(base, NONE, packs), [
      { ruleId: 'some-rule', packId: 'core', severity: 'warn', targetId: 'e-reporting-reads', question: 'Why?', why: 'Because.' },
    ]).find((edge) => edge.id === 'e-reporting-reads')!
    const existingWithGoing: LinkFlowEdge = { ...existing, data: { ...carried(existing), going: 'call', playKey: 'step-1' } }
    expect(carried(existingWithGoing).questions?.count).toBe(1)
    const [old, proposed] = withPreviewFlow(real.nodes, [existingWithGoing], retargetDelta, retargetChecked, base, packs, NONE).edges

    // What was handed over is not touched: the marked old route is a connection of its own.
    expect(carried(existingWithGoing).preview).toBeUndefined()
    expect(old && carried(old).preview).toBe('removed')
    expect(proposed).toMatchObject({ source: 'q-payments', target: 'db-payments', selected: false, selectable: false, focusable: false, deletable: false, interactionWidth: 0 })
    expect(proposed && carried(proposed)).toMatchObject({ label: carried(existing).label, call: carried(existing).call, line: carried(existing).line, questions: null, preview: 'added' })
    expect(proposed && carried(proposed).going).toBeUndefined()
    expect(proposed && carried(proposed).playKey).toBeUndefined()

    // A changed interaction on the retargeted edge is reflected in the clone's call/label.
    const changedChecked: Model = {
      ...retargetChecked,
      edges: retargetChecked.edges.map((candidate) => (
        candidate.id === 'e-reporting-reads'
          ? { ...candidate, label: undefined, props: { ...candidate.props, interaction: 'sends' } }
          : candidate
      )),
    }
    const changedDelta = previewDelta(base, changedChecked)
    const [, changedProposed] = withPreviewFlow(real.nodes, [existingWithGoing], changedDelta, changedChecked, base, packs, NONE).edges
    expect(changedProposed && carried(changedProposed).call).toBe('async')
    expect(changedProposed && carried(changedProposed).label).not.toBe(carried(existing).label)
    expect(changedProposed && carried(changedProposed).questions).toBeNull()

    // The old route leaves Reporting by its right side and the new one the queue by its top; both arrive at the
    // database, the old one at its left side and the new one, under it, at its bottom.
    const oldLine = old ? line(old) : []
    const newLine = proposed ? line(proposed) : []
    expect(oldLine.length).toBeGreaterThanOrEqual(2)
    expect(newLine.length).toBeGreaterThanOrEqual(2)
    expect(sideNearest(rectOf(base, 'svc-reporting'), oldLine[0]!)).toBe('right')
    expect(sideNearest(rectOf(retargetChecked, 'q-payments'), newLine[0]!)).toBe('top')
    expect(within(rectOf(base, 'db-payments'), oldLine.at(-1)!)).toBe(true)
    expect(within(rectOf(base, 'db-payments'), newLine.at(-1)!)).toBe(true)
    expect(sideNearest(rectOf(base, 'db-payments'), oldLine.at(-1)!)).toBe('left')
    expect(sideNearest(rectOf(base, 'db-payments'), newLine.at(-1)!)).toBe('bottom')
  })

  it('ghost edges are routed with the real ones so lanes are kept', () => {
    // A block whose right side already carries two connections, and a proposal that adds a third, lower, joined to it too.
    const diagram = model([node('a', 'service'), node('b', 'service'), node('d', 'service')], [edge('a', 'b', {}, 'e-ab'), edge('a', 'd', {}, 'e-ad')])
    diagram.layout.a = { x: 0, y: 0, w: 200, h: 64 }
    diagram.layout.b = { x: 400, y: 0, w: 200, h: 64 }
    diagram.layout.d = { x: 400, y: 200, w: 200, h: 64 }
    const draft: Model = { ...diagram, nodes: [...diagram.nodes, node('c', 'service')], edges: [...diagram.edges, edge('a', 'c', {}, 'e-ac')], layout: { ...diagram.layout, c: { x: 400, y: 100, w: 200, h: 64 } } }
    const shared: PreviewDelta = { addedNodes: ['c'], removedNodes: [], addedEdges: ['e-ac'], removedEdges: [], retargeted: [] }
    const real = drawnFrom(diagram)
    const drawn = withPreviewFlow(real.nodes, real.edges, shared, draft, diagram, packs, NONE)
    const byId = (id: string) => drawn.edges.find((edge) => edge.id === id)!

    // Every ghost has a line of two points or more.
    expect(carried(byId('e-ac')).preview).toBe('added')
    expect(line(byId('e-ac')).length).toBeGreaterThanOrEqual(2)

    // The router spreads the three anchors on a's right side corner to corner, since three do not fit a link's width
    // apart on a 64-tall side: the real connections, alone at y=28 and y=52, move to y=12 and y=32, and the ghost
    // leaves at y=52, 40 and 20 from them (20 is (64 - 2 * CORNER) / 2). Where they turn, the real one at x=288 and
    // the ghost at x=312 take a lane each, a link's width apart.
    const leaves = (edges: LinkFlowEdge[], id: string) => pieces(line(edges.find((edge) => edge.id === id)!))[0]![0]
    expect(real.edges.map((edge) => leaves(real.edges, edge.id).y)).toEqual([28, 52])
    expect(leaves(drawn.edges, 'e-ab')).toEqual({ x: 200, y: 12 })
    expect(leaves(drawn.edges, 'e-ad')).toEqual({ x: 200, y: 32 })
    expect(leaves(drawn.edges, 'e-ac')).toEqual({ x: 200, y: 52 })
    expect(Math.abs(leaves(drawn.edges, 'e-ac').y - leaves(drawn.edges, 'e-ad').y)).toBe((64 - 2 * CORNER) / 2)
    expect(Math.abs(leaves(drawn.edges, 'e-ac').y - leaves(drawn.edges, 'e-ab').y)).toBe(40)
    expect(line(byId('e-ad'))[1]?.x).toBe(288)
    expect(line(byId('e-ac'))[1]?.x).toBe(312)
    expect(Math.abs(line(byId('e-ac'))[1]!.x - line(byId('e-ad'))[1]!.x)).toBe(LINK_GAP)
  })

  it('in the shipped example the queue stands on clear ground, so no real connection moves for the ghosts', () => {
    const real = drawnFrom(base)
    const drawn = withPreviewFlow(real.nodes, real.edges, delta, checked, base, packs, NONE)
    const ghosts = drawn.edges.filter((edge) => carried(edge).preview === 'added')
    expect(ghosts.map((edge) => edge.id)).toEqual(['e-publish', 'e-consume'])
    for (const ghost of ghosts) expect(line(ghost).length).toBeGreaterThanOrEqual(2)
    // Payments → the queue leaves Payments by its bottom, where nothing else does; the queue → Reporting arrives at Reporting's top.
    const payments = rectOf(base, 'svc-payments'), reporting = rectOf(base, 'svc-reporting')
    expect(sideNearest(payments, pieces(line(ghosts[0]!))[0]![0])).toBe('bottom')
    expect(sideNearest(reporting, pieces(line(ghosts[1]!)).at(-1)![1])).toBe('top')
    // Every real connection is the one handed over, and the one that would go keeps its line.
    const rest = drawn.edges.filter((edge) => carried(edge).preview !== 'added')
    expect(rest.map((edge) => edge.id)).toEqual(real.edges.map((edge) => edge.id))
    expect(rest.filter((edge) => edge.id !== 'e-reporting-reads')).toEqual(real.edges.filter((edge) => edge.id !== 'e-reporting-reads'))
    const reads = rest.find((edge) => edge.id === 'e-reporting-reads')!
    expect(carried(reads).preview).toBe('removed')
    expect(line(reads)).toEqual(line(real.edges.find((edge) => edge.id === 'e-reporting-reads')!))
  })

  it('marks removed groups and notes as classes, and treats added groups or notes as unsupported', () => {
    const diagram = model([node('zone', 'group', { kind: 'zone' }), node('n', NOTE_TYPE)], [])
    const real = drawnFrom(diagram)
    const gone: Model = { ...diagram, nodes: [], layout: {} }
    const drawn = withPreviewFlow(real.nodes, real.edges, previewDelta(diagram, gone), gone, diagram, packs, NONE)
    expect(drawn.nodes.map((node) => [node.id, node.className, node.data])).toEqual([
      ['zone', 'block--preview-removed', {}],
      ['n', 'block--preview-removed', {}],
    ])
    // An added group or note makes the preview unsupported, so withPreviewFlow returns inputs unchanged.
    expect(previewUnsupported(delta, checked)).toBe(false)
    const team: Model = { ...diagram, nodes: [...diagram.nodes, node('team', 'group', { kind: 'team' })], layout: { ...diagram.layout, team: { x: 600, y: 0, w: 200, h: 64 } } }
    const teamDelta = previewDelta(diagram, team)
    expect(previewUnsupported(teamDelta, team)).toBe(true)
    const skipped = withPreviewFlow(real.nodes, real.edges, teamDelta, team, diagram, packs, NONE)
    expect(skipped.nodes).toBe(real.nodes)
    expect(skipped.edges).toBe(real.edges)
    const addedNote: Model = { ...diagram, nodes: [...diagram.nodes, node('note-2', NOTE_TYPE)], layout: { ...diagram.layout, 'note-2': { x: 600, y: 120, w: 200, h: 64 } } }
    expect(previewUnsupported(previewDelta(diagram, addedNote), addedNote)).toBe(true)
  })

  it('maps the selected set onto ghost render ids without making ghosts selectable', () => {
    const real = drawnFrom(base)
    const drawn = withPreviewFlow(real.nodes, real.edges, delta, checked, base, packs, new Set(['q-payments', 'e-publish']))
    const ghostNode = drawn.nodes.find((candidate) => candidate.id === 'q-payments')
    const ghostEdge = drawn.edges.find((candidate) => candidate.id === 'e-publish')
    const otherGhostEdge = drawn.edges.find((candidate) => candidate.id === 'e-consume')
    expect(ghostNode).toMatchObject({ selected: true, selectable: false })
    expect(ghostEdge).toMatchObject({ selected: true, selectable: false })
    expect(otherGhostEdge).toMatchObject({ selected: false, selectable: false })

    const retargeted = withPreviewFlow(real.nodes, real.edges, retargetDelta, retargetChecked, base, packs, new Set(['e-reporting-reads::proposed']))
    expect(retargeted.edges.find((candidate) => candidate.id === 'e-reporting-reads')).toMatchObject({ selected: false })
    expect(retargeted.edges.find((candidate) => candidate.id === 'e-reporting-reads::proposed')).toMatchObject({ selected: true, selectable: false })
  })

  it('refreshes an existing edge when its label or badge rect changed even if its route points match', () => {
    const real = drawnFrom(base)
    const stale = real.edges.map((candidate) => {
      if (candidate.id !== 'e-reporting-reads' || !candidate.data?.route) return candidate
      return { ...candidate, data: { ...candidate.data, route: { ...candidate.data.route, label: { x: 0, y: 0, w: 10, h: 10 } } } }
    })
    const drawn = withPreviewFlow(real.nodes, stale, delta, checked, base, packs, NONE)
    const updated = drawn.edges.find((candidate) => candidate.id === 'e-reporting-reads')!
    const expected = real.edges.find((candidate) => candidate.id === 'e-reporting-reads')!
    // Points stayed identical while the ghost queue pushed the label clear from y=203 to y=263.
    expect(line(updated)).toEqual(line(expected))
    expect(carried(updated).route?.label).not.toEqual({ x: 0, y: 0, w: 10, h: 10 })
    expect(carried(updated).route?.label).not.toEqual(carried(expected).route?.label)
    expect(carried(updated).route?.label?.y).toBe(263)
  })

  it('keeps an unchanged real edge route and its reserved evidence spacing when showEvidence is enabled', () => {
    const unknownEdge = {
      ...edge('a', 'b', { call: 'sync' }, 'e-ab'),
      label: 'reads',
      evidence: { '': { origin: 'inferred' as const, tool: 'outline import' } },
    }
    const diagram = model([node('a', 'service'), node('b', 'database')], [unknownEdge])
    diagram.layout.a = { x: 0, y: 0, w: 200, h: 64 }
    diagram.layout.b = { x: 420, y: 0, w: 200, h: 64 }
    const finding = { ruleId: 'some-rule', packId: 'core', severity: 'warn' as const, targetId: 'e-ab', question: 'Why?', why: 'Because.' }
    const asked = new Set(['e-ab'])
    const evidenceRoutes = routesOf(diagram, asked, packs, true)
    const plainRoutes = routesOf(diagram, asked, packs, false)
    const realNodes = toFlowNodes(diagram, NONE, [finding], {}, packs, badgeReachesOf(diagram, evidenceRoutes))
    const realEdges = toFlowEdges(diagram, NONE, {}, evidenceRoutes, [finding])
    const realEdge = realEdges.find((candidate) => candidate.id === 'e-ab')!

    // Confirm the evidence-aware route actually reserves extra room for the unknown prompt compared to the plain route.
    expect(carried(realEdge).route?.label?.w).toBeGreaterThan(plainRoutes.get('e-ab')?.label?.w ?? 0)
    expect(carried(realEdge).route?.badge).not.toEqual(plainRoutes.get('e-ab')?.badge)

    const withFarGhost: Model = {
      ...diagram,
      nodes: [...diagram.nodes, node('far', 'queue')],
      layout: { ...diagram.layout, far: { x: 1200, y: 800, w: 200, h: 64 } },
    }
    const farDelta = previewDelta(diagram, withFarGhost)

    // Ghost ON with active evidence mode: unchanged edge keeps its exact object reference and reserved spacing.
    const shown = withPreviewFlow(realNodes, realEdges, farDelta, withFarGhost, diagram, packs, NONE, true)
    const keptEdge = shown.edges.find((candidate) => candidate.id === 'e-ab')!
    expect(keptEdge).toBe(realEdge)
    expect(carried(keptEdge).route?.label?.w).toBe(evidenceRoutes.get('e-ab')?.label?.w)
    expect(carried(keptEdge).route?.badge).toEqual(evidenceRoutes.get('e-ab')?.badge)

    // Ghost OFF (null delta): unchanged edge remains the exact same object.
    const cleared = withPreviewFlow(realNodes, realEdges, null, withFarGhost, diagram, packs, NONE, true)
    expect(cleared.edges.find((candidate) => candidate.id === 'e-ab')).toBe(realEdge)
  })

  it('recomputes badge reaches from combined routes and clears obsolete reaches on kept blocks', () => {
    // Two asked real edges share upper's bottom edge; adding a third ghost edge between the same blocks shifts their badges.
    const diagram = model([node('upper', 'service'), node('lower', 'service')], [edge('upper', 'lower', {}, 'e1'), edge('upper', 'lower', {}, 'e2')])
    diagram.layout.upper = { x: 0, y: 0, w: 140, h: 400 }
    diagram.layout.lower = { x: 0, y: 432, w: 140, h: 80 }
    const findings = [
      { ruleId: 'some-rule', packId: 'core', severity: 'warn' as const, targetId: 'e1', question: 'Why?', why: 'Because.' },
      { ruleId: 'some-rule', packId: 'core', severity: 'warn' as const, targetId: 'e2', question: 'Why?', why: 'Because.' },
    ]
    const asked = new Set(['e1', 'e2'])
    const draft: Model = {
      ...diagram,
      edges: [...diagram.edges, edge('upper', 'lower', {}, 'e3')],
    }
    const baseRoutes = routesOf(diagram, asked, packs)
    const combinedRoutes = routesOf(draft, asked, packs)
    const baseReaches = badgeReachesOf(diagram, baseRoutes)
    const expectedReaches = badgeReachesOf(diagram, combinedRoutes)

    // Sanity check: the ghost edge actually shifted the badge reaches on upper.
    expect(expectedReaches.get('upper')?.length).toBe(2)
    expect(expectedReaches.get('upper')).not.toEqual(baseReaches.get('upper'))

    const realNodes = toFlowNodes(diagram, NONE, findings, {}, packs, baseReaches).map((flowNode) => (
      flowNode.type === 'block' && flowNode.id === 'lower'
        ? { ...flowNode, data: { ...flowNode.data, reaches: [{ left: 10, right: 32 }] } }
        : flowNode
    ))
    const realEdges = toFlowEdges(diagram, NONE, {}, baseRoutes, findings)
    const drawn = withPreviewFlow(realNodes, realEdges, previewDelta(diagram, draft), draft, diagram, packs, NONE)
    const upperNode = drawn.nodes.find((candidate) => candidate.id === 'upper')
    const lowerNode = drawn.nodes.find((candidate) => candidate.id === 'lower')
    expect(upperNode?.type === 'block' ? upperNode.data.reaches : undefined).toEqual(expectedReaches.get('upper'))
    expect(lowerNode?.type === 'block' && lowerNode.data.reaches).toBeUndefined()
  })

  it('null delta returns the input arrays unchanged', () => {
    const real = drawnFrom(base)
    expect(withPreviewFlow(real.nodes, real.edges, null, checked, base, packs, NONE).nodes).toBe(real.nodes)
    expect(withPreviewFlow(real.nodes, real.edges, null, checked, base, packs, NONE).edges).toBe(real.edges)
  })

  // The preview re-routes the drawing with the questions the canvas shows, blocks included: their count hangs over a
  // corner, and the router keeps the words off it. Asked of the connections alone, an unrelated proposal that shifts a
  // line drops the count from the router's view and walks the words back under the badge.
  it('a questioned block keeps its count in the re-routed lines where an unrelated proposal moves them', () => {
    const questioned: Model = {
      version: 1,
      nodes: [node('a', 'service'), node('b', 'service')],
      edges: [{ ...edge('a', 'b', { call: 'sync', timeoutMs: 3000, retries: 0, circuitBreaker: true }, 'ab'), label: 'payment ledger' }],
      layout: { a: { x: 100, y: 100, w: 200, h: 80 }, b: { x: 367, y: 44, w: 200, h: 80 } },
      dismissed: [],
      packs: [],
    }
    const findings: readonly Finding[] = [{ ruleId: 'some-rule', packId: 'core', severity: 'warn', targetId: 'a', question: 'Why?', why: 'Because.' }]
    const nodes = toFlowNodes(questioned, NONE, findings, {}, packs)
    const edges = toFlowEdges(questioned, NONE, {}, routesOf(questioned, new Set(['a']), packs, true), findings)
    const unrelated = structuredClone(questioned)
    unrelated.nodes.push(node('extra', 'service'))
    unrelated.layout.extra = { x: 900, y: 900, w: 200, h: 80 }
    const preview = withPreviewFlow(nodes, edges, previewDelta(questioned, unrelated), unrelated, questioned, packs, NONE, true)
    expect(carried(preview.edges[0]!).route?.label).toEqual(carried(edges[0]!).route?.label)
  })
})
