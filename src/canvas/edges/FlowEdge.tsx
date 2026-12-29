import { BaseEdge, EdgeLabelRenderer, useReactFlow, useViewportStore } from '@xyflow/react'
import type { EdgeProps } from '@xyflow/react'
import { Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { FocusEvent, PointerEvent } from 'react'
import { lazyPart } from '../../panels/lazyPart.ts'
import { TravelDot } from './TravelDot.tsx'
import { showMarks } from '../../state/reviewMarks.ts'
import { useUi } from '../../state/ui.ts'
import { useDiagram } from '../../state/store.ts'
import { NO_FACT, edgeFactState } from '../factState.ts'
import { pressBadge } from '../focus.ts'
import { decisionMarkerPoint, pairedMarkerHitRadius } from '../decisionEdgeStatus.ts'
import { finishEditing, focusStays } from '../focusedItem.ts'
import { WORDS } from '../routing.ts'
import { trace } from '../routeHelpers.ts'
import type { LinkFlowEdge } from '../toFlow.ts'
import { LinkWords } from './linkWords.ts'
import '../fact-states.css'

const EdgeControls = lazyPart(() => import('./EdgeControls.tsx').then((part) => ({ default: part.EdgeControls })))
const EdgeLabelEditor = lazyPart(() => import('./EdgeLabelEditor.tsx').then((part) => ({ default: part.EdgeLabelEditor })))
type EdgeCurves = typeof import('../edgeCurves.ts')
let edgeCurves: EdgeCurves | null = null
const loadEdgeCurves = () => import('../edgeCurves.ts').then((mod) => (edgeCurves = mod))

/**
 * A connection between two blocks. A synchronous call is a solid line; an asynchronous call is a
 * dashed line. The line of each is worked out for the whole diagram at once, and the words on it
 * sit over the line with the line cut away under them. A selected connection is drawn in the
 * accent colour over a soft halo, so it stands out from the rest. While a step of a flow plays,
 * the connections it travels along carry a dot and are lit.
 *
 * A connection with open questions about it carries how many, in a badge on its line where the
 * router found room beside its words, as a block carries them at its corner. The badge is a button
 * to the review, as a block's is, and not a way to select the connection.
 */

/** How wide a connection is to the pointer, in pixels on screen. */
const PICK_PIXELS = 14

/** How far the badge of a connection is to a finger, from its middle, in pixels on screen. */
const BADGE_PIXELS = 22

export function FlowEdge({ id, selected, data, markerStart, markerEnd }: EdgeProps<LinkFlowEdge>) {
  // How wide the picking line is drawn, in canvas units, so that it stays about PICK_PIXELS wide on
  // screen at any zoom. Rounded up to a whole unit, the edges redraw only when that number changes.
  const pickWidth = useViewportStore((state) => Math.ceil(PICK_PIXELS / state.transform[2]))
  // Whether this line is the one just made, lit for a moment so the eye finds it.
  const flashing = useUi((state) => state.flashEdge === id)
  // How far the badge is to a finger, in canvas units, so that it is 22 pixels from its middle on the screen at any zoom.
  const badgeReach = useViewportStore((state) => Math.ceil(BADGE_PIXELS / state.transform[2]))
  const cut = useContext(LinkWords)
  // Whether the questions of the badge are listed beside it just now.
  const listed = useUi((state) => state.questionTip?.target === id)
  // Whether this edge's decision explanation popover is open just now (#1125).
  const decisionOpen = useUi((state) => state.decisionPopover?.edgeId === id)
  // How many comments were left beside this connection, for the mark beside its words.
  const comments = useDiagram((state) => (state.model.comments ?? []).filter((comment) => comment.target === id).length)
  const flow = useReactFlow()
  const [labelPreview, setLabelPreview] = useState<{ x: number; y: number; t: number } | null>(null)
  const [labelDragging, setLabelDragging] = useState(false)
  const labelDragRef = useRef<{ pointerId: number; startX: number; startY: number; moved: boolean; t: number } | null>(null)
  const labelCancelledRef = useRef(false)
  useEffect(() => {
    if (!labelDragging) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      labelCancelledRef.current = true
      labelDragRef.current = null
      setLabelDragging(false)
      setLabelPreview(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [labelDragging])
  const edge = useDiagram((state) => state.model.edges.find((candidate) => candidate.id === id))
  const renaming = useUi((state) => state.renamingEdge === id)
  const zoom = useViewportStore((state) => (selected || renaming ? state.transform[2] : 1))
  const markerZoom = useViewportStore((state) => (data?.decisionMarker && data.questions && data.route?.badge ? state.transform[2] : 1))
  const canEdit = useUi((state) => !state.viewOnly && !state.presenting && !state.recording)
  const marked = useUi(showMarks)
  const fact = useMemo(() => (edge ? edgeFactState(edge) : NO_FACT), [edge])
  // A connection whose block is missing, or has not been given a size yet, has no line to draw.
  if (!data?.route) return null
  const openEvidence = () => {
    const ui = useUi.getState()
    ui.select({ nodes: [], edges: [id] })
    ui.setTab('properties')
    if (!ui.panelOpen) ui.togglePanel()
  }
  const { d, label, lines, whole, badge } = data.route
  const questions = data.questions
  const decisionMarker = data.decisionMarker
  const hasPairedBadge = Boolean(decisionMarker && questions && badge)
  const hitRadius = pairedMarkerHitRadius(badgeReach, hasPairedBadge, markerZoom)
  const decisionSpot = decisionMarker ? decisionMarkerPoint(data.route, Boolean(questions && badge), markerZoom) : null
  // The questions of the badge are listed beside it while the pointer rests on it or the keys hold it.
  // Ignore touch pointerenter so tapping a badge on Safari/iOS goes straight to Review without a stuck hover card.
  const restOn = (event: FocusEvent<SVGGElement> | PointerEvent<SVGGElement>) => {
    if ('pointerType' in event && event.pointerType === 'touch') return
    useUi.getState().restOnBadge(id, event.currentTarget)
  }

  const startRename = (event: { stopPropagation: () => void }) => {
    if (!canEdit) return
    event.stopPropagation()
    useUi.getState().setRenamingEdge(id)
  }

  const labelCenter = labelPreview
    ? { x: labelPreview.x, y: labelPreview.y }
    : label
      ? { x: label.x + label.w / 2, y: label.y + label.h / 2 }
      : null

  const onLabelPointerDown = (event: PointerEvent<SVGGElement>) => {
    if (!selected || !canEdit || event.button !== 0 || data.route!.points.length < 2) return
    event.stopPropagation()
    labelCancelledRef.current = false
    event.currentTarget.setPointerCapture(event.pointerId)
    labelDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false, t: 0.5 }
    if (!edgeCurves) void loadEdgeCurves()
    setLabelDragging(true)
  }

  const onLabelPointerMove = (event: PointerEvent<SVGGElement>) => {
    const active = labelDragRef.current
    if (!active || active.pointerId !== event.pointerId || labelCancelledRef.current) return
    const dist = Math.hypot(event.clientX - active.startX, event.clientY - active.startY)
    if (!active.moved && dist < 4) return
    if (!edgeCurves) {
      void loadEdgeCurves()
      return
    }
    active.moved = true
    event.stopPropagation()
    const target = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const cubic = data.line === 'curved' ? edgeCurves.parseCubicPath(data.route!.d) : null
    const t = cubic ? edgeCurves.closestTOnCubic(cubic, target) : edgeCurves.closestTOnPolyline(data.route!.points, target)
    active.t = t
    const at = cubic ? edgeCurves.pointAlongCubic(cubic, t) : edgeCurves.pointAlongPolyline(data.route!.points, t)
    setLabelPreview({ x: at.x, y: at.y, t })
  }

  const onLabelPointerUp = (event: PointerEvent<SVGGElement>) => {
    const active = labelDragRef.current
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    setLabelDragging(false)
    setLabelPreview(null)
    if (!active || active.pointerId !== event.pointerId) return
    labelDragRef.current = null
    if (labelCancelledRef.current || !active.moved || event.type === 'pointercancel') {
      labelCancelledRef.current = false
      return
    }
    event.stopPropagation()
    const diagram = useDiagram.getState()
    const existing = diagram.model.edgeLayout?.[id]
    diagram.setEdgeLayout(id, { ...existing, labelAt: active.t })
  }

  return (
    <>
      <g mask={cut === null ? undefined : `url(#${cut})`}>
        {data.difference && <path className={`link__difference is-${data.difference}`} d={d} />}
        {selected && <path className="link__halo" d={d} />}
        <BaseEdge id={id} path={d} markerStart={markerStart} markerEnd={markerEnd} className={['link', `link--${data.call}`, flashing ? 'is-flash' : null].filter(Boolean).join(' ')} />
        {/* A wide, invisible line over the path, so a pointer can pick the connection without landing exactly on a hairline. */}
        <path className="link__hit" d={d} style={{ strokeWidth: pickWidth }} onDoubleClick={startRename} />
        {data.going && <TravelDot key={data.playKey} going={data.going} d={d} />}
      </g>
      {/* Controls sit under the label so transparent segment hit strokes never intercept label dragging. */}
      {selected && canEdit && !renaming && (
        <Suspense fallback={null}>
          <EdgeControls id={id} line={data.line} points={data.route.points} labelRect={label} pickWidth={pickWidth} zoom={zoom} screenToFlowPosition={flow.screenToFlowPosition} tracePath={trace} onDoubleClick={startRename} />
        </Suspense>
      )}
      {/* The words are drawn outside the cut, in the same layer as their line, so a selected line cannot cover them. */}
      {label && !renaming && labelCenter && (
        <g
          className={['link__label', selected ? 'is-selected' : null, selected && canEdit ? 'is-draggable' : null, data.derived ? 'is-derived' : null, marked && fact.assumed ? 'is-assumed' : null].filter(Boolean).join(' ')}
          data-fact-state={!marked || fact.state === 'none' ? undefined : fact.state}
          transform={`translate(${labelCenter.x} ${labelCenter.y})`}
          onDoubleClick={startRename}
          onPointerDown={onLabelPointerDown}
          onPointerMove={onLabelPointerMove}
          onPointerUp={onLabelPointerUp}
          onPointerCancel={onLabelPointerUp}
        >
          {/* Where the lines do not say all of it, the whole of it is said while the words are hovered. It is the group's, since the box below is what takes the pointer. */}
          {!whole && <title>{data.label}</title>}
          {/* The box the words take up takes a click for them, and hands it on to the connection. */}
          <rect className="link__words" x={-label.w / 2} y={-label.h / 2} width={label.w} height={label.h} />
          <text textAnchor="middle" dominantBaseline="central">
            {lines.length === 1
              ? lines[0]
              : // One under the other, a line apart, the first lifted by half of what the others add, so that the words stay on the line.
                lines.map((line, at) => (
                  <tspan key={at} x={0} dy={at === 0 ? -((lines.length - 1) * WORDS.height) / 2 : WORDS.height}>
                    {line}
                  </tspan>
                ))}
          </text>
          {marked && fact.assumed && (
            <>
              <line
                className="link__fact-underline"
                x1={-label.w / 2 + 4}
                x2={label.w / 2 - 4}
                y1={(lines.length * WORDS.height) / 2 - 1}
                y2={(lines.length * WORDS.height) / 2 - 1}
                aria-hidden="true"
              />
              <text className="link__fact-assumed" x={0} y={data.label ? (lines.length * WORDS.height) / 2 + 12 : 4} textAnchor="middle">
                assumed
              </text>
            </>
          )}
          {marked && fact.unknown && (
            <g
              className="link__fact-unknown"
              role="button"
              tabIndex={0}
              aria-label="Unknown evidence. Open properties to add or confirm evidence."
              transform={`translate(${label.w / 2 + 11} 0)`}
              onClick={(event) => {
                event.stopPropagation()
                openEvidence()
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                event.stopPropagation()
                openEvidence()
              }}
            >
              <title>Unknown — add or confirm evidence in Properties</title>
              <circle className="link__fact-unknown-ring" r="10" />
              <circle className="link__fact-unknown-disc" r="8" />
              <text>?</text>
            </g>
          )}
          {/* A step that times out hangs its filling clock above the words; one that turns back at a breaker hangs the break there;
              one that tries again says so under them. They sit where the words are, which is the middle of the line. */}
          {data.going === 'timeout' && (
            <g className="link__clock" transform="translate(0 -22)" aria-hidden="true">
              <circle r="9" />
              <path className="link__clock-hand" d="M0 -5L0 0L4 0" />
              <path className="link__clock-fill" d="M0 -9A9 9 0 0 1 9 0" />
            </g>
          )}
          {data.going === 'breaker' && (
            <g className="link__break" transform="translate(0 -22)" aria-hidden="true">
              <path d="M-6 3L6 -3" />
              <path d="M-6 8L6 2" />
            </g>
          )}
          {data.going === 'retry' && (
            <g className="link__again" transform={fact.assumed && marked ? 'translate(0 42)' : 'translate(0 24)'} aria-hidden="true">
              <text textAnchor="middle">again</text>
            </g>
          )}
          {/* Words left beside the connection are read in its properties. The mark says they are there, and how many. */}
          {comments > 0 && (
            <g className="link__comments" role="img" aria-label={`${comments} comment${comments === 1 ? '' : 's'}. Open its properties to read them.`}>
              <title>{`${comments} comment${comments === 1 ? '' : 's'}. Open its properties to read them.`}</title>
              <circle cx={-label.w / 2 - 10} cy={0} r={4} />
            </g>
          )}
        </g>
      )}
      {/* The count of open questions is a button, as a block's is: a press takes it to the review, and its questions are listed beside it while the pointer rests on it or the keys hold it (QuestionTip.tsx). */}
      {questions && badge && (
        <g
          className={`link__badge is-${questions.severity}${questions.blocking ? ' is-blocking' : ''}`}
          role="button"
          tabIndex={0}
          aria-label={`${questions.count} open ${questions.count === 1 ? 'question' : 'questions'}. Show ${questions.count === 1 ? 'it' : 'them'} in the review.`}
          aria-describedby={listed ? 'question-tip' : undefined}
          transform={`translate(${badge.x + badge.w / 2} ${badge.y + badge.h / 2})`}
          onClick={(event) => {
            // The connection under the badge must not also take the click: the review is what a press opens.
            event.stopPropagation()
            // A click made by the keys has no clicks behind it, and the focus then follows to the first card.
            pressBadge({ edge: id }, event.detail === 0)
          }}
          onPointerEnter={restOn}
          onPointerLeave={() => useUi.getState().leaveBadge(id)}
          onFocus={restOn}
          onBlur={() => useUi.getState().leaveBadge(id)}
          // A group standing for a button is not pressed by Enter on its own, as a button is: the keys are read here. They go no
          // further, for the canvas library would have the connection around it act on them too.
          onKeyDown={(event) => {
            // Escape puts the list of its questions away, and goes on to do what Escape does elsewhere.
            if (event.key === 'Escape') useUi.getState().leaveBadge(id)
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            pressBadge({ edge: id }, true)
          }}
        >
          {/* The room round the badge for a finger, on a screen that is touched (canvas.css says when it is drawn). */}
          <circle className="link__badge-hit" r={hitRadius} />
          <circle className="link__badge-ring" r="11" />
          <circle className="link__badge-disc" r="9" />
          <text>{questions.count}</text>
        </g>
      )}
      {decisionMarker && decisionSpot && (
        <g
          className={`link__decision-marker is-${decisionMarker.kind}`}
          role="button"
          tabIndex={0}
          aria-label={decisionMarker.label}
          aria-expanded={decisionOpen}
          aria-controls={decisionOpen ? 'decision-popover' : undefined}
          transform={`translate(${decisionSpot.x} ${decisionSpot.y})`}
          onClick={(event) => {
            event.stopPropagation()
            useUi.getState().openDecisionPopover(id, event.currentTarget)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              useUi.getState().closeDecisionPopover(id)
              return
            }
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            useUi.getState().openDecisionPopover(id, event.currentTarget)
          }}
        >
          <circle className="link__badge-hit" r={hitRadius} />
          <circle className="link__decision-ring" r="11" />
          {decisionMarker.kind === 'violated' ? (
            <>
              <path className="link__decision-shape" d="M0 -9L8.5 7L-8.5 7Z" strokeLinejoin="round" />
              <text y="2">!</text>
            </>
          ) : decisionMarker.kind === 'unknown' ? (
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
      )}
      {renaming && edge && (
        <EdgeLabelRenderer>
          <Suspense fallback={null}>
            <EdgeLabelEditor id={id} explicitLabel={edge.label ?? ''} placeholder={data.label} labelRect={label} points={data.route.points} zoom={zoom} onFinish={finishEditing} shouldStayOpen={focusStays} />
          </Suspense>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
