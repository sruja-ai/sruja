import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { narrowWindow } from '../../state/layout.ts'
import { cameraTime } from '../../state/playback.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import type { DecisionEdgeKind } from '../decisionEdgeStatus.ts'
import { decisionMarkerPoint, pairedMarkerHitRadius } from '../decisionMarkerSpot.ts'
import { DecisionPopover } from '../DecisionPopover.tsx'
import { useDecisionPopover } from '../decisionPopoverState.ts'
import type { DecisionMarkerBuilder } from '../decisionPopoverState.ts'
import { buildDecisionMarkers } from './decisionMarkersLoader.ts'
import type { Route } from '../routing.ts'
import './decision-marker.css'

/** Keeps the saved Return-to-connection target valid and restores edge + viewport when requested. */
export function DecisionReturnSync({ flow, onBuilder }: { flow: ReactFlowInstance; onBuilder: (set: () => DecisionMarkerBuilder) => void }) {
  const popoverOpen = useDecisionPopover((state) => state.popover !== null)
  const edgeReturn = useDecisionPopover((state) => state.edgeReturn)
  const edges = useDiagram((state) => state.model.edges)
  const [returnSlot, setReturnSlot] = useState<HTMLElement | null>(null)
  const validReturn = edgeReturn !== null && edges.some((edge) => edge.id === edgeReturn.edgeId && edge.from === edgeReturn.from && edge.to === edgeReturn.to)
  useEffect(() => {
    onBuilder(() => buildDecisionMarkers)
  }, [onBuilder])
  useEffect(() => {
    if (edgeReturn && !validReturn) useDecisionPopover.getState().setReturn(null)
  }, [edgeReturn, validReturn])
  useEffect(() => {
    if (!validReturn) return
    const find = () => setReturnSlot(document.getElementById('decision-return'))
    find()
    const obs = new MutationObserver(find)
    obs.observe(document.body, { childList: true, subtree: true })
    return () => {
      obs.disconnect()
      setReturnSlot(null)
    }
  }, [validReturn])
  useEffect(() => {
    if (!edgeReturn?.requested) return
    const target = edgeReturn
    useDecisionPopover.getState().setReturn(null)
    if (!useDiagram.getState().model.edges.some((edge) => edge.id === target.edgeId && edge.from === target.from && edge.to === target.to)) return
    useUi.getState().select({ edges: [target.edgeId] }, { keepTab: true })
    if (narrowWindow()) useUi.setState({ panelOpen: false })
    void flow.setViewport(target.viewport, { duration: cameraTime(200) })
  }, [edgeReturn, flow])
  const returnButton = validReturn && returnSlot
    ? createPortal(
      <button type="button" className="link-button decisions__return" onClick={() => useDecisionPopover.getState().requestReturn()}>
        Return to connection
      </button>,
      returnSlot,
    )
    : null
  return (
    <>
      {popoverOpen ? <DecisionPopover getViewport={flow.getViewport} /> : null}
      {returnButton}
    </>
  )
}

/** Reads current React Flow zoom from the DOM viewport transform so this lazy chunk never imports @xyflow/react. */
function useDomZoom(active: boolean): number {
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    if (!active) return
    const vp = document.querySelector('.react-flow__viewport')
    if (!vp) return
    const read = () => {
      const m = getComputedStyle(vp).transform.match(/matrix\(([^,]+)/)
      const next = m ? Number(m[1]) : 1
      if (Number.isFinite(next) && next > 0) setZoom(next)
    }
    read()
    const obs = new MutationObserver(read)
    obs.observe(vp, { attributes: true, attributeFilter: ['style'] })
    return () => obs.disconnect()
  }, [active])
  return active ? zoom : 1
}

/** Quiet SVG marker button loaded lazily with bound-decision checks so FlowEdge stays small at startup (#1125). */
export function DecisionMarkerButton({
  id,
  kind,
  label,
  route,
  hasPairedBadge,
  badgeReach,
}: {
  id: string
  kind: DecisionEdgeKind
  label: string
  route: Route
  hasPairedBadge: boolean
  badgeReach: number
}) {
  const open = useDecisionPopover((state) => state.popover?.edgeId === id)
  const zoom = useDomZoom(hasPairedBadge)
  const spot = decisionMarkerPoint(route, hasPairedBadge, zoom)
  const hit = pairedMarkerHitRadius(badgeReach, hasPairedBadge, zoom)
  return (
    <g
      className={`link__decision-marker is-${kind}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-expanded={open}
      aria-controls={open ? 'decision-popover' : undefined}
      transform={`translate(${spot.x} ${spot.y})`}
      onClick={(event) => {
        event.stopPropagation()
        useDecisionPopover.getState().open(id, event.currentTarget)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          useDecisionPopover.getState().close(id)
          return
        }
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        event.stopPropagation()
        useDecisionPopover.getState().open(id, event.currentTarget)
      }}
    >
      <circle className="link__badge-hit" r={hit} />
      <circle className="link__decision-ring" r="11" />
      {kind === 'violated' ? (
        <>
          <path className="link__decision-shape" d="M0 -9L8.5 7L-8.5 7Z" strokeLinejoin="round" />
          <text y="2">!</text>
        </>
      ) : kind === 'unknown' ? (
        <>
          <path className="link__decision-shape" d="M0 -9L9 0L0 9L-9 0Z" strokeLinejoin="round" />
          <text>?</text>
        </>
      ) : (
        <>
          <circle className="link__decision-shape" r="8" />
          <text>✓</text>
        </>
      )}
    </g>
  )
}
