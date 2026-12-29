import { designFindings } from './designFindings.ts'
import { useEffect, useMemo, useState } from 'react'
import { boundsOf, groupKind, isGroup, rectOf } from '../model/groups.ts'
import { spotOf } from '../model/playback.ts'
import type { Travel } from '../model/playback.ts'
import type { Model } from '../model/types.ts'
import { paletteEntry } from '../packs/resolve.ts'
import type { Finding } from '../rules/types.ts'
import { useHighContrast } from '../state/layout.ts'
import { useOverlappingIds } from '../state/overlaps.ts'
import { useStage } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { showMarks } from '../state/reviewMarks.ts'
import { useUi } from '../state/ui.ts'
import { blockFocusOf, fadesOutsideBlockFocus } from './blockFocus.ts'
import { comparisonMarks } from './comparisonMarks.ts'
import type { DecisionEdgeMarker } from './decisionEdgeStatus.ts'

type DecisionMarkerModule = {
  decisionCheckOf: typeof import('../rules/decisionCheck.ts').decisionCheckOf
  decisionEdgeMarkersOf: typeof import('./decisionEdgeStatus.ts').decisionEdgeMarkersOf
  Button: import('react').ComponentType<never>
}
let loadedDecisionMarkers: DecisionMarkerModule | null = null
let loadingDecisionMarkers: Promise<DecisionMarkerModule> | null = null
function loadDecisionMarkers(): Promise<DecisionMarkerModule> {
  if (loadedDecisionMarkers) return Promise.resolve(loadedDecisionMarkers)
  loadingDecisionMarkers ??= Promise.all([
    import('../rules/decisionCheck.ts'),
    import('./decisionEdgeStatus.ts'),
    import('./edges/DecisionMarkerButton.tsx'),
  ]).then(([checkMod, markerMod, btnMod]) => {
    loadedDecisionMarkers = {
      decisionCheckOf: checkMod.decisionCheckOf,
      decisionEdgeMarkersOf: markerMod.decisionEdgeMarkersOf,
      Button: btnMod.DecisionMarkerButton as import('react').ComponentType<never>,
    }
    return loadedDecisionMarkers
  })
  return loadingDecisionMarkers
}
import { badgeReachesOf, routesOf } from './routing.ts'
import type { Route } from './routing.ts'
import { toFlowEdges, toFlowNodes } from './toFlow.ts'

const NOTHING: ReadonlySet<string> = new Set()
/** The questions on show while an audience is watching: none. */
const NO_QUESTIONS: readonly Finding[] = []

/**
 * Returns the routes with no words on a connection that only says it is unspecified: its dotted line says so already, and an
 * audience can do nothing about it. One a step times out or tries again on keeps them, since those marks hang on the words.
 */
function withoutUnspecifiedWords(routes: ReadonlyMap<string, Route>, model: Model, travelling: ReadonlyMap<string, Travel> | undefined): ReadonlyMap<string, Route> {
  const quiet = new Map(routes)
  for (const edge of model.edges) {
    const route = routes.get(edge.id)
    const kind = travelling?.get(edge.id)?.kind ?? 'call'
    if (route && edge.props.interaction === 'unspecified' && !edge.label?.trim() && kind === 'call') quiet.set(edge.id, { ...route, label: null, lines: [] })
  }
  return quiet
}

/**
 * The diagram as the canvas draws it: its blocks and connections with what is picked out on them, dimmed and lit as the
 * layer and the step on show make them, the words on the connections, the piece of the canvas their lines may be cut out
 * of, and the colours of the small map.
 * `zoomedOut` says the view is below the low-zoom threshold. `fadedAround` is the block the rest is faded around, if any.
 */
export function useDrawnDiagram(zoomedOut = false) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const findings = useDiagram((state) => state.findings)
  const selectedNodes = useUi((state) => state.selected.nodes)
  const selectedEdges = useUi((state) => state.selected.edges)
  const marked = useUi(showMarks)
  const presenting = useUi((state) => state.presenting)
  const recording = useUi((state) => state.recording)
  const viewOnly = useUi((state) => state.viewOnly)
  const layerFocus = useUi((state) => state.layerFocus)
  const tool = useUi((state) => state.tool)
  const linkFrom = useUi((state) => state.linkFrom)
  const reviewSelection = useUi((state) => state.selected === state.reviewSelection ? state.reviewSelection : null)
  const projector = useUi((state) => state.theme === 'projector')
  const highContrast = useHighContrast()
  // The step of a flow on show: the one being presented, or the one chosen in the Flows tab.
  const stage = useStage()
  const nodeSelection = useMemo(() => new Set(selectedNodes), [selectedNodes])
  const edgeSelection = useMemo(() => new Set(selectedEdges), [selectedEdges])
  // While an audience is watching, or a scenario is being recorded, nothing is picked out: the selection stays as it was, but is not shown.
  const shown = presenting || recording
  const pickedNodes = useMemo(() => (shown ? NOTHING : nodeSelection), [shown, nodeSelection])
  const pickedEdges = useMemo(() => (shown ? NOTHING : edgeSelection), [shown, edgeSelection])
  const comparisonShown = useUi((state) => state.comparisonShown)
  const compared = shown || stage ? null : comparisonShown
  // Worked out again as the diagram is edited, so a mark goes once its difference does.
  const comparison = useMemo(() => (compared ? comparisonMarks({ model, packs }, compared.other) : null), [compared, model, packs])
  const reviewFocus = shown || stage || projector || highContrast ? null : reviewSelection
  // Read only while one block is picked, so crossing the zoom threshold otherwise redraws no block.
  const fadesRest = pickedNodes.size === 1 && fadesOutsideBlockFocus({ viewOnly, zoomedOut })
  // Dimming precedence: presentation/recording playback > review jump > comparison > layer focus > single-block focus.
  const marks = useMemo(() => {
    if (reviewFocus) {
      const edge = model.edges.find((edge) => reviewFocus.edges.includes(edge.id))
      const target = model.nodes.find((node) => reviewFocus.nodes.includes(node.id))
      if (edge || target) {
        const keptNodes = edge ? [edge.from, edge.to] : reviewFocus.nodes
        return {
          nodes: new Set(model.nodes.filter((node) => !keptNodes.includes(node.id)).map((node) => node.id)),
          edges: new Set(model.edges.filter((item) => item !== edge).map((item) => item.id)),
          fadedAround: !edge && target && reviewFocus.nodes.length === 1 ? target.id : null,
        }
      }
    }
    // The outlines of a comparison are enough where dimming would cost contrast.
    if (comparison && layerFocus === null && !projector && !highContrast) return { nodes: comparison.dimmed.blocks, edges: comparison.dimmed.connections }
    if (layerFocus !== null || stage) {
      const inLayer = new Set(model.nodes.filter((node) => node.layer === layerFocus).map((node) => node.id))
      const spot = stage ? spotOf(model, stage.frame) : undefined
      return {
        nodes: new Set(model.nodes.filter((node) => (layerFocus !== null && !inLayer.has(node.id)) || spot?.dimmedBlocks.has(node.id)).map((node) => node.id)),
        edges: new Set(model.edges.filter((edge) => (layerFocus !== null && (!inLayer.has(edge.from) || !inLayer.has(edge.to))) || spot?.dimmedLinks.has(edge.id)).map((edge) => edge.id)),
        lit: spot?.lit,
        down: spot?.down,
        travelling: spot?.travelling,
        // Which step is on show, so a connection's motion is begun again each time the step changes.
        playing: spot ? (stage?.frame.step?.id ?? null) : null,
      }
    }
    // Single-block focus: highlight the selected block, its direct connections and the blocks they reach.
    if (!shown && !reviewSelection && !comparison && tool !== 'connect' && linkFrom === null && pickedNodes.size === 1 && pickedEdges.size === 0) {
      const [focusId] = pickedNodes
      const focus = focusId === undefined ? null : blockFocusOf(model, focusId)
      if (focus && focusId !== undefined) {
        return {
          nodes: fadesRest ? focus.outsideNodes : NOTHING,
          edges: fadesRest ? focus.outsideEdges : NOTHING,
          neighbourNodes: focus.neighbourNodes,
          neighbourEdges: focus.neighbourEdges,
          blockFocused: true,
          fadedAround: fadesRest ? focusId : null,
        }
      }
    }
    return {
      nodes: NOTHING,
      edges: NOTHING,
    }
  }, [model, layerFocus, stage, reviewFocus, reviewSelection, comparison, projector, highContrast, shown, tool, linkFrom, pickedNodes, pickedEdges, fadesRest])
  // What sits on top of something else is outlined, so it can be found and moved.
  const overlapping = useOverlappingIds()
  // Filter only the canvas. Review cards and CI still include every unconfirmed value.
  const asked = useMemo(() => (marked ? designFindings(findings) : NO_QUESTIONS), [marked, findings])
  const hasBindings = Boolean(model.decisionBindings)
  const [markerMod, setMarkerMod] = useState<DecisionMarkerModule | null>(() => loadedDecisionMarkers)
  useEffect(() => {
    if (!hasBindings || markerMod) return
    let active = true
    void loadDecisionMarkers().then((mod) => { if (active) setMarkerMod(mod) })
    return () => { active = false }
  }, [hasBindings, markerMod])
  const decisionMarkers = useMemo((): ReadonlyMap<string, DecisionEdgeMarker> | undefined => {
    if (presenting || !hasBindings || !markerMod) return undefined
    const raw = markerMod.decisionEdgeMarkersOf(model, markerMod.decisionCheckOf(model, '', packs), packs)
    if (raw.size === 0) return undefined
    const map = new Map<string, DecisionEdgeMarker>()
    for (const [id, marker] of raw) map.set(id, { ...marker, Button: markerMod.Button })
    return map
  }, [presenting, hasBindings, markerMod, model, packs])
  // The connections with an open question about them carry a badge for it, as a block does, so the router finds each a place.
  const askedLinks = useMemo(() => new Set(asked.map((finding) => finding.targetId)), [asked])
  // Every connection's line is worked out from where the blocks sit: once for each change to the
  // diagram, and not again when only the selection changes.
  const drawnRoutes = useMemo(() => routesOf(model, askedLinks, packs, marked), [model, askedLinks, packs, marked])
  const routes = useMemo(() => (!marked ? withoutUnspecifiedWords(drawnRoutes, model, marks.travelling) : drawnRoutes), [marked, drawnRoutes, model, marks.travelling])
  // The question badges that stand where a block's bottom-edge mark hangs, so the mark steps
  // aside for them: once for each change to the diagram or the questions on the connections,
  // like the lines the badges stand on.
  const reaches = useMemo(() => badgeReachesOf(model, routes), [model, routes])
  const nodes = useMemo(
    () => toFlowNodes(model, pickedNodes, asked, { statedOnly: !marked, dimmed: marks.nodes, neighbour: marks.neighbourNodes, overlapping, lit: marks.lit, down: marks.down, differing: comparison?.blocks }, packs, reaches),
    [model, pickedNodes, asked, marked, marks, comparison, overlapping, packs, reaches],
  )
  const edges = useMemo(
    () => toFlowEdges(model, pickedEdges, { dimmed: marks.edges, neighbour: marks.neighbourEdges, travelling: marks.travelling, playing: marks.playing, differing: comparison?.connections, decisionMarkers }, routes, asked),
    [model, pickedEdges, marks, comparison, decisionMarkers, routes, asked],
  )
  // The words on the connections, and the piece of the canvas they may be cut out of the lines in.
  const words = useMemo(() => edges.flatMap((edge) => edge.data?.route?.label ?? []), [edges])
  const cutAround = useMemo(() => boundsOf(model.nodes.map((node) => rectOf(model, node.id))), [model])
  const blockColours = useMemo(
    () =>
      new Map(
        model.nodes.map((node) => [
          node.id,
          // A group takes the colour of its kind on the small map, as it does on the canvas.
          isGroup(node) ? `var(--group-${groupKind(node)})` : (paletteEntry(packs, node.type)?.colour ?? 'var(--ink-300)'),
        ]),
      ),
    [model, packs],
  )

  return { nodes, edges, words, cutAround, blockColours, comparisonShown, comparison, blockFocused: marks.blockFocused === true, fadedAround: marks.fadedAround ?? null }
}
