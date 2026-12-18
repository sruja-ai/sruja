import { Maximize, Minus, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { chipWidthOf, contextLayoutOf, contextLayoutVerticalOf } from './overviewLayout.ts'
import type { OverviewTarget, SystemContext } from './systemOverview.ts'
import { IconButton } from './IconButton.tsx'

/*
 * The context drawing of the overview: the people and apps on one side, the system in the middle,
 * what is outside it on the other, and the drawn joins between them, with their direction. It is a
 * picture, so it says what it shows to a screen reader — and each participant of it is itself the
 * way in: a box focused or pressed opens the drawing it is named in, so nothing is said twice.
 */

const ZOOM_STEP = 0.2
const ZOOM_MIN = 0.6
const ZOOM_MAX = 2.4

const ROLE_WORD: Record<SystemContext['participants'][number]['role'], string> = {
  person: 'Person',
  client: 'Client app',
  system: 'This system',
  external: 'External system',
}

/** The picture of who and what surrounds the system, sized to its own drawing. A drawing wider
    than the room it has stands in rows one under another instead, so its words never shrink. */
export function OverviewContextMap({ context, systemName, onOpen }: { context: SystemContext; systemName: string; onOpen?: (target: OverviewTarget) => void }) {
  const [zoom, setZoom] = useState(1)
  const sheet = useRef<HTMLDivElement>(null)
  const [sheetWidth, setSheetWidth] = useState(0)
  const horizontal = useMemo(() => contextLayoutOf(context.participants, context.relations), [context])
  // When the wide drawing does not fit the room it has, the same participants and joins stand in
  // rows one under another, wrapped to the room's width.
  const vertical = useMemo(
    () => (sheetWidth > 0 && horizontal.width > sheetWidth ? contextLayoutVerticalOf(context.participants, context.relations, sheetWidth) : null),
    [context, sheetWidth, horizontal.width],
  )
  const layout = vertical ?? horizontal
  const people = context.participants.filter((one) => one.role === 'person' || one.role === 'client').length
  const outside = context.participants.filter((one) => one.role === 'external').length
  const said = `${context.participants.length} around ${systemName}: ${people} people or apps, ${outside} outside, with the drawn joins between them. Each of them opens the drawing it is named in.`

  useEffect(() => {
    const seen = sheet.current
    if (!seen || typeof ResizeObserver !== 'function') return
    const watch = new ResizeObserver((entries) => setSheetWidth(entries[0]?.contentRect.width ?? 0))
    watch.observe(seen)
    return () => watch.disconnect()
  }, [])

  const step = (by: number) => setZoom((at) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((at + by) * 10) / 10)))
  const openParticipant = (one: SystemContext['participants'][number]) => {
    if (one.target && onOpen) onOpen(one.target)
  }
  // The words of the joins stand out of the first glance: a join says its words when it is pointed
  // at or focused, and the rest stay quiet.
  const [saidJoin, setSaidJoin] = useState<string | null>(null)

  return (
    <figure className="overview-map">
      <div className="overview-map__scroll" ref={sheet}>
        <svg
          className="overview-map__svg"
          width={Math.round(layout.width * zoom)}
          height={Math.round(layout.height * zoom)}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-label={said}
        >
          <defs>
            <marker id="overview-map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path className="overview-map__arrow" d="M 0 1 L 9 5 L 0 9 z" />
            </marker>
          </defs>
          {layout.edges.map((edge) => (
            <polyline
              key={edge.id}
              className="overview-map__join"
              points={edge.points.map((point) => `${point.x},${point.y}`).join(' ')}
              markerEnd="url(#overview-map-arrow)"
            />
          ))}
          {layout.edges.map((edge) => {
            const from = context.participants.find((one) => one.id === edge.from)?.name ?? edge.from
            const to = context.participants.find((one) => one.id === edge.to)?.name ?? edge.to
            const words = labelOf(context, edge.id)
            return (
              <polyline
                key={`${edge.id}:ask`}
                className="overview-map__hit"
                points={edge.points.map((point) => `${point.x},${point.y}`).join(' ')}
                tabIndex={0}
                role="button"
                aria-label={`From ${from} to ${to}${words === '' ? '' : `: ${words}`}`}
                onFocus={() => setSaidJoin(edge.id)}
                onBlur={() => setSaidJoin((at) => (at === edge.id ? null : at))}
                onMouseEnter={() => setSaidJoin(edge.id)}
                onMouseLeave={() => setSaidJoin((at) => (at === edge.id ? null : at))}
              />
            )
          })}
          {layout.nodes.map((node) => {
            const one = context.participants.find((candidate) => candidate.id === node.id)
            if (!one) return null
            const kind = one.unconnected ? 'overview-map__box is-alone' : one.indirect ? 'overview-map__box is-indirect' : one.role === 'system' ? 'overview-map__box is-system' : 'overview-map__box'
            const said = `${one.name}, ${ROLE_WORD[one.role]}${one.indirect ? ', reached through another' : ''}${one.unconnected ? ', drawn with no connection' : ''}`
            return (
              <g
                key={node.id}
                transform={`translate(${node.x} ${node.y})`}
                className="overview-map__group"
                tabIndex={0}
                role="button"
                aria-label={`${said}. Open it`}
                onClick={() => openParticipant(one)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    openParticipant(one)
                  }
                }}
              >
                <rect className={kind} width={node.w} height={node.h} rx={8} />
                <text className="overview-map__name" x={node.w / 2} y={one.typeLabel === null ? node.h / 2 + 4 : node.h / 2 - 4} textAnchor="middle">
                  {one.name}
                </text>
                <text className="overview-map__role" x={node.w / 2} y={node.h / 2 + 16} textAnchor="middle">
                  {one.role === 'system' ? 'This system' : (one.typeLabel ?? ROLE_WORD[one.role])}
                </text>
              </g>
            )
          })}
          {/* The words of the one join asked for, on a chip drawn last. */}
          {layout.edges.map((edge) =>
            edge.labelAt !== null && saidJoin === edge.id ? (
              <g key={`${edge.id}:words`} className="overview-map__label" transform={`translate(${edge.labelAt.x} ${edge.labelAt.y})`}>
                <rect className="overview-map__chip" x={-chipWidthOf(labelOf(context, edge.id)) / 2} y={-9} width={chipWidthOf(labelOf(context, edge.id))} height={17} rx={5} />
                <text className="overview-map__words" y={3.5} textAnchor="middle">
                  {labelOf(context, edge.id)}
                </text>
              </g>
            ) : null,
          )}
        </svg>
      </div>
      <div className="overview-map__tools">
        <IconButton label="Zoom out of the context" onClick={() => step(-ZOOM_STEP)}>
          <Minus size={16} />
        </IconButton>
        <IconButton label="Zoom into the context" onClick={() => step(ZOOM_STEP)}>
          <Plus size={16} />
        </IconButton>
        <IconButton label="Fit the context to its sheet" onClick={() => setZoom(1)}>
          <Maximize size={16} />
        </IconButton>
      </div>
    </figure>
  )
}

/** The words of one join, looked up from the context it was laid out from. */
function labelOf(context: SystemContext, relationId: string): string {
  return context.relations.find((relation) => relation.id === relationId)?.label ?? ''
}
