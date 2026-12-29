import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { decisionCheckOf } from '../../rules/decisionCheck.ts'
import { narrowWindow } from '../../state/layout.ts'
import { cameraTime } from '../../state/playback.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { decisionEdgeMarkersOf, type DecisionEdgeKind } from '../decisionEdgeStatus.ts'
import { decisionMarkerPoint, pairedMarkerHitRadius } from '../decisionMarkerSpot.ts'
import { DecisionPopover } from '../DecisionPopover.tsx'
import { useDecisionPopover } from '../decisionPopoverState.ts'
import type { Route } from '../routing.ts'
import './decision-marker.css'

type EdgePlacement = { id: string; route: Route; hasPairedBadge: boolean; badgeReach: number }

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
    const frame = requestAnimationFrame(read)
    const obs = new MutationObserver(read)
    obs.observe(vp, { attributes: true, attributeFilter: ['style'] })
    return () => {
      cancelAnimationFrame(frame)
      obs.disconnect()
    }
  }, [active])
  return active ? zoom : 1
}

/** Keeps bound-decision markers, popover, and Return-to-connection link completely out of the startup bundle (#1125). */
export function DecisionReturnSync({ flow }: { flow: ReactFlowInstance }) {
  const popoverOpen = useDecisionPopover((state) => state.popover !== null)
  const edgeReturn = useDecisionPopover((state) => state.edgeReturn)
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const findings = useDiagram((state) => state.findings)
  const presenting = useUi((state) => state.presenting)
  const [viewportEl, setViewportEl] = useState<Element | null>(null)
  const [returnSlot, setReturnSlot] = useState<HTMLElement | null>(null)
  const [placements, setPlacements] = useState<EdgePlacement[]>([])

  const markers = useMemo(() => {
    if (presenting || !model.decisionBindings) return null
    const map = decisionEdgeMarkersOf(model, decisionCheckOf(model, '', packs), packs)
    return map.size > 0 ? map : null
  }, [presenting, model, packs])

  const hasPaired = placements.some((item) => item.hasPairedBadge && markers?.has(item.id))
  const zoom = useDomZoom(hasPaired)

  const validReturn = edgeReturn !== null && model.edges.some((edge) => edge.id === edgeReturn.edgeId && edge.from === edgeReturn.from && edge.to === edgeReturn.to)

  useEffect(() => {
    if (typeof document === 'undefined' || !markers) return
    const sync = () => {
      setViewportEl(document.querySelector('.react-flow__viewport'))
      const next: EdgePlacement[] = []
      for (const edge of flow.getEdges()) {
        if (!markers.has(edge.id)) continue
        const data = edge.data as { route?: Route; questions?: unknown; badgeReach?: number } | undefined
        if (!data?.route) continue
        next.push({
          id: edge.id,
          route: data.route,
          hasPairedBadge: Boolean(data.questions && data.route.badge),
          badgeReach: typeof data.badgeReach === 'number' ? data.badgeReach : 16,
        })
      }
      setPlacements(next)
    }
    const frame = requestAnimationFrame(sync)
    return () => cancelAnimationFrame(frame)
  }, [flow, markers, model, findings, packs])

  useEffect(() => {
    if (edgeReturn && !validReturn) useDecisionPopover.getState().setReturn(null)
  }, [edgeReturn, validReturn])

  useEffect(() => {
    if (!validReturn || typeof document === 'undefined') return
    const find = () => setReturnSlot(document.getElementById('decision-return'))
    const frame = requestAnimationFrame(find)
    const obs = new MutationObserver(find)
    obs.observe(document.body, { childList: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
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

  const markerOverlay = markers && viewportEl && placements.length > 0
    ? createPortal(
      <svg className="link__decision-markers" aria-hidden={false}>
        {placements.map((item) => {
          const marker = markers.get(item.id)
          if (!marker) return null
          return (
            <DecisionMarkerButton
              key={item.id}
              id={item.id}
              kind={marker.kind}
              label={marker.label}
              route={item.route}
              hasPairedBadge={item.hasPairedBadge}
              badgeReach={item.badgeReach}
              zoom={item.hasPairedBadge ? zoom : 1}
            />
          )
        })}
      </svg>,
      viewportEl,
    )
    : null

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
      {markerOverlay}
      {popoverOpen ? <DecisionPopover getViewport={flow.getViewport} /> : null}
      {returnButton}
    </>
  )
}

/** Quiet SVG marker button rendered inside the viewport overlay when a model has bound decisions (#1125). */
export function DecisionMarkerButton({
  id,
  kind,
  label,
  route,
  hasPairedBadge,
  badgeReach,
  zoom = 1,
}: {
  id: string
  kind: DecisionEdgeKind
  label: string
  route: Route
  hasPairedBadge: boolean
  badgeReach: number
  zoom?: number
}) {
  const open = useDecisionPopover((state) => state.popover?.edgeId === id)
  const spot = decisionMarkerPoint(route, hasPairedBadge, zoom)
  const hit = pairedMarkerHitRadius(badgeReach, hasPairedBadge, zoom)

  useEffect(() => {
    if (!hasPairedBadge || typeof document === 'undefined') return
    const badgeHit = document.querySelector(`.react-flow__edge[data-id="${CSS.escape(id)}"] .link__badge-hit`)
    if (!badgeHit) return
    const prev = badgeHit.getAttribute('r')
    badgeHit.setAttribute('r', String(hit))
    return () => {
      if (prev === null) badgeHit.removeAttribute('r')
      else badgeHit.setAttribute('r', prev)
    }
  }, [id, hasPairedBadge, hit])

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
