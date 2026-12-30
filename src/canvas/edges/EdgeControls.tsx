import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { absPositionsOf, isGroup, joinsLikeBlock, rectOf } from '../../model/groups.ts'
import { EDGE_WAYPOINT_LIMIT } from '../../model/edgeLayout.ts'
import { reconnectEdge } from '../../model/reconnectEdge.ts'
import type { Rect } from '../../model/groups.ts'
import type { Point } from '../../model/ops.ts'
import type { EdgeAnchor, LineStyle, Model } from '../../model/types.ts'
import { useDiagram } from '../../state/store.ts'
import { dragOrthogonalSegment, isHorizontalSegment, snapAnchorOnBlock } from '../edgeDrag.ts'

type SegmentDrag = {
  kind: 'segment'
  segmentIndex: number
  startX: number
  startY: number
  moved: boolean
  previewPoints: Point[]
  waypoints: Point[] | null
  pointerId: number
}

type EndDrag = {
  kind: 'end'
  end: 'from' | 'to'
  pointerId: number
  fixed: Point
  cursor: Point
  hoveredNodeId: string | null
  hoveredBox: Rect | null
  snap: { anchor: EdgeAnchor; point: Point; pinned: boolean } | null
}

type DragState = SegmentDrag | EndDrag

type EdgeControlsProps = {
  id: string
  line: LineStyle
  points: readonly Point[]
  labelRect: Rect | null
  pickWidth: number
  zoom: number
  screenToFlowPosition: (point: Point) => Point
  tracePath: (points: readonly Point[], radius: number) => string
  onDoubleClick?: (event: { stopPropagation: () => void }) => void
}

/** Hit-test the smallest connectable block/group containing `point` in world coordinates in O(n). */
function nodeAtPoint(model: Model, point: Point, fixedId: string, _end: 'from' | 'to'): { id: string; box: Rect } | null {
  const fixedNode = model.nodes.find((node) => node.id === fixedId)
  if (!fixedNode || !joinsLikeBlock(fixedNode)) return null
  const positions = absPositionsOf(model, model.layout)
  let best: { id: string; box: Rect; area: number; isGroup: boolean } | null = null
  for (const node of model.nodes) {
    if (node.id === fixedId) continue
    const pos = positions.get(node.id) ?? { x: 0, y: 0 }
    const size = model.layout[node.id]
    const box: Rect = { x: pos.x, y: pos.y, w: size?.w ?? 0, h: size?.h ?? 0 }
    if (point.x < box.x || point.x > box.x + box.w || point.y < box.y || point.y > box.y + box.h) continue
    if (!joinsLikeBlock(node)) continue
    const area = box.w * box.h
    const group = isGroup(node)
    // Prefer regular blocks over containing groups, and smallest nested group otherwise.
    if (!best || (!group && best.isGroup) || (group === best.isGroup && area < best.area)) {
      best = { id: node.id, box, area, isGroup: group }
    }
  }
  return best ? { id: best.id, box: best.box } : null
}

/**
 * Interactive grips rendered on a selected connection outside the word mask:
 * - Drag any orthogonal segment (or its midpoint handle) perpendicularly to reroute.
 * - Drag either endpoint circle to reconnect to another block, pin a side (rim drop), or auto-anchor (body drop).
 * All drags keep a local preview and commit a single undo step on release; Escape/cancel discards cleanly.
 */
export function EdgeControls({ id, line, points, labelRect, pickWidth, zoom, screenToFlowPosition, tracePath, onDoubleClick }: EdgeControlsProps) {
  const scale = 1 / Math.max(zoom, 0.05)
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const cancelledRef = useRef(false)
  const suppressClickRef = useRef(false)

  useEffect(() => {
    dragRef.current = drag
  }, [drag])

  // Escape cancels an active drag without polluting undo history.
  useEffect(() => {
    if (!drag) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      cancelledRef.current = true
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [drag])

  if (points.length < 2) return null

  const orthogonal = line !== 'straight' && line !== 'curved'
  const start = points[0]!
  const end = points[points.length - 1]!
  const segments = points.slice(1).map((to, index) => [points[index]!, to] as const)

  const beginSegmentDrag = (event: ReactPointerEvent<SVGElement>, segmentIndex: number) => {
    if (event.button !== 0) return
    event.stopPropagation()
    cancelledRef.current = false
    suppressClickRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({
      kind: 'segment',
      segmentIndex,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      previewPoints: points.map((p) => ({ x: p.x, y: p.y })),
      waypoints: null,
      pointerId: event.pointerId,
    })
  }

  const moveSegmentDrag = (event: ReactPointerEvent<SVGElement>) => {
    const active = dragRef.current
    if (!active || active.kind !== 'segment' || active.pointerId !== event.pointerId) return
    event.stopPropagation()
    const moved = active.moved || Math.hypot(event.clientX - active.startX, event.clientY - active.startY) >= 2
    if (!moved) return
    const target = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const model = useDiagram.getState().model
    const edge = model.edges.find((candidate) => candidate.id === id)
    if (!edge) return
    const waypoints = dragOrthogonalSegment(points, active.segmentIndex, target, rectOf(model, edge.from), rectOf(model, edge.to))
    // Keep the drag clamped below the schema limit so release never silently truncates bends.
    if (waypoints && waypoints.length > EDGE_WAYPOINT_LIMIT) return
    const previewPoints = waypoints ? [start, ...waypoints, end] : [start, end]
    const next: SegmentDrag = { ...active, moved: true, previewPoints, waypoints }
    dragRef.current = next
    setDrag(next)
  }

  const endSegmentDrag = (event: ReactPointerEvent<SVGElement>) => {
    const active = dragRef.current
    if (!active || active.kind !== 'segment' || active.pointerId !== event.pointerId) return
    event.stopPropagation()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    dragRef.current = null
    setDrag(null)
    if (!active.moved || cancelledRef.current || event.type === 'pointercancel') {
      cancelledRef.current = false
      return
    }
    const diagram = useDiagram.getState()
    const existing = diagram.model.edgeLayout?.[id]
    const nextLayout = existing ? { ...existing } : {}
    if (active.waypoints && active.waypoints.length > 0) nextLayout.waypoints = active.waypoints
    else delete nextLayout.waypoints
    diagram.setEdgeLayout(id, nextLayout)
  }

  const beginEndDrag = (event: ReactPointerEvent<SVGCircleElement>, which: 'from' | 'to') => {
    if (event.button !== 0) return
    event.stopPropagation()
    cancelledRef.current = false
    suppressClickRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    const cursor = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    setDrag({
      kind: 'end',
      end: which,
      pointerId: event.pointerId,
      fixed: which === 'from' ? end : start,
      cursor,
      hoveredNodeId: null,
      hoveredBox: null,
      snap: null,
    })
  }

  const moveEndDrag = (event: ReactPointerEvent<SVGCircleElement>) => {
    const active = dragRef.current
    if (!active || active.kind !== 'end' || active.pointerId !== event.pointerId) return
    event.stopPropagation()
    const cursor = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const model = useDiagram.getState().model
    const edge = model.edges.find((candidate) => candidate.id === id)
    if (!edge) return
    const fixedId = active.end === 'from' ? edge.to : edge.from
    const hit = nodeAtPoint(model, cursor, fixedId, active.end)
    const snap = hit ? snapAnchorOnBlock(hit.box, cursor, 20 * scale) : null
    const next: EndDrag = {
      ...active,
      cursor,
      hoveredNodeId: hit?.id ?? null,
      hoveredBox: hit?.box ?? null,
      snap,
    }
    dragRef.current = next
    setDrag(next)
  }

  const finishEndDrag = (event: ReactPointerEvent<SVGCircleElement>) => {
    const active = dragRef.current
    if (!active || active.kind !== 'end' || active.pointerId !== event.pointerId) return
    event.stopPropagation()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    dragRef.current = null
    setDrag(null)
    if (cancelledRef.current || event.type === 'pointercancel' || !active.hoveredNodeId || !active.snap) {
      cancelledRef.current = false
      return
    }
    const diagram = useDiagram.getState()
    const edge = diagram.model.edges.find((candidate) => candidate.id === id)
    if (!edge) return
    // Rim drop pins the chosen side/offset; body drop restores automatic side choice.
    const anchor = active.snap.pinned ? active.snap.anchor : null
    const targetId = active.hoveredNodeId
    diagram.edit((model) =>
      reconnectEdge(model, id, {
        from: active.end === 'from' ? targetId : edge.from,
        to: active.end === 'to' ? targetId : edge.to,
        ...(active.end === 'from' ? { fromAnchor: anchor } : { toAnchor: anchor }),
      }),
    )
  }

  const swallowClick = (event: { stopPropagation: () => void }) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      event.stopPropagation()
    }
  }

  const gripRadius = 5 * scale
  const hitRadius = 12 * scale
  const segmentGripRadius = 4 * scale

  return (
    <g className="link__controls nodrag nopan" onClick={swallowClick}>
      {/* Orthogonal segment hit areas + subtle midpoint grips */}
      {orthogonal &&
        segments.map(([a, b], index) => {
          const length = Math.hypot(b.x - a.x, b.y - a.y)
          if (length < 18) return null
          const horizontal = isHorizontalSegment(a, b)
          const midX = (a.x + b.x) / 2
          const midY = (a.y + b.y) / 2
          const coversLabel = Boolean(
            labelRect && midX >= labelRect.x - 4 && midX <= labelRect.x + labelRect.w + 4 && midY >= labelRect.y - 4 && midY <= labelRect.y + labelRect.h + 4,
          )
          const segmentPath = `M${a.x} ${a.y}L${b.x} ${b.y}`
          return (
            <g key={index}>
              <path
                className={`link__segment-hit ${horizontal ? 'is-ns' : 'is-ew'}`}
                d={segmentPath}
                style={{ strokeWidth: pickWidth }}
                onDoubleClick={onDoubleClick}
                onPointerDown={(event) => beginSegmentDrag(event, index)}
                onPointerMove={moveSegmentDrag}
                onPointerUp={endSegmentDrag}
                onPointerCancel={endSegmentDrag}
              />
              {!coversLabel && (
                <circle
                  className={`link__segment-grip ${horizontal ? 'is-ns' : 'is-ew'}`}
                  cx={midX}
                  cy={midY}
                  r={segmentGripRadius}
                  style={{ strokeWidth: 1.5 * scale }}
                  aria-label="Drag to reroute this segment"
                  onDoubleClick={onDoubleClick}
                  onPointerDown={(event) => beginSegmentDrag(event, index)}
                  onPointerMove={moveSegmentDrag}
                  onPointerUp={endSegmentDrag}
                  onPointerCancel={endSegmentDrag}
                />
              )}
            </g>
          )
        })}

      {/* Live preview while dragging a segment */}
      {drag?.kind === 'segment' && (
        <path
          className="link__drag-preview"
          d={tracePath(drag.previewPoints, line === 'angled' ? 0 : 14)}
          style={{ strokeWidth: 2.5 * scale }}
        />
      )}

      {/* Live preview + snap indicator while reconnecting an endpoint */}
      {drag?.kind === 'end' && (
        <>
          {drag.hoveredBox && (
            <rect
              className={`link__reconnect-box ${drag.snap?.pinned ? 'is-pinned' : 'is-auto'}`}
              x={drag.hoveredBox.x}
              y={drag.hoveredBox.y}
              width={drag.hoveredBox.w}
              height={drag.hoveredBox.h}
              rx={8}
              style={{ strokeWidth: 2 * scale }}
            />
          )}
          <path
            className="link__drag-preview is-dashed"
            d={`M${drag.fixed.x} ${drag.fixed.y}L${drag.snap?.pinned ? drag.snap.point.x : drag.cursor.x} ${drag.snap?.pinned ? drag.snap.point.y : drag.cursor.y}`}
            style={{ strokeWidth: 2 * scale, strokeDasharray: `${6 * scale} ${4 * scale}` }}
          />
          {drag.snap?.pinned && (
            <circle
              className="link__reconnect-snap"
              cx={drag.snap.point.x}
              cy={drag.snap.point.y}
              r={6 * scale}
              style={{ strokeWidth: 2 * scale }}
            />
          )}
        </>
      )}

      {/* Endpoint reconnect handles at actual rendered route ends */}
      {(['from', 'to'] as const).map((which) => {
        const at = which === 'from' ? start : end
        return (
          <g key={which} className="link__end-handle">
            <circle
              className="link__end-hit"
              cx={at.x}
              cy={at.y}
              r={hitRadius}
              aria-label={which === 'from' ? 'Drag to reconnect start' : 'Drag to reconnect end'}
              onPointerDown={(event) => beginEndDrag(event, which)}
              onPointerMove={moveEndDrag}
              onPointerUp={finishEndDrag}
              onPointerCancel={finishEndDrag}
            />
            <circle
              className="link__end-grip"
              cx={at.x}
              cy={at.y}
              r={gripRadius}
              style={{ strokeWidth: 2 * scale }}
            />
          </g>
        )
      })}
    </g>
  )
}
