import { Maximize, Minus, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { chipWidthOf, contextLayoutOf } from './overviewLayout.ts'
import type { OverviewTarget, SystemContext } from './systemOverview.ts'
import { IconButton } from './IconButton.tsx'

/*
 * The context drawing of the overview: the people and apps on one side, the system in the middle,
 * what is outside it on the other, and the drawn joins between them, with their direction. It is a
 * picture, so it says what it shows to a screen reader — and each participant of it is itself the
 * way in: a box focused or pressed opens the drawing it is named in, so nothing is said twice.
 */

const ZOOM_STEP = 0.2
const ZOOM_MIN = 0.4
const ZOOM_MAX = 2.4
/** The smallest zoom the fit starts at: below this the words stop being words, and scrolling reads better. */
const FIT_FLOOR = 0.55

const ROLE_WORD: Record<SystemContext['participants'][number]['role'], string> = {
  person: 'Person',
  client: 'Client app',
  system: 'This system',
  external: 'External system',
}

/** The picture of who and what surrounds the system, sized to its own drawing. */
export function OverviewContextMap({ context, systemName, onOpen }: { context: SystemContext; systemName: string; onOpen?: (target: OverviewTarget) => void }) {
  const [zoom, setZoom] = useState(1)
  const sheet = useRef<HTMLDivElement>(null)
  const layout = useMemo(() => contextLayoutOf(context.participants, context.relations), [context])
  const people = context.participants.filter((one) => one.role === 'person' || one.role === 'client').length
  const outside = context.participants.filter((one) => one.role === 'external').length
  const said = `${context.participants.length} around ${systemName}: ${people} people or apps, ${outside} outside, with the drawn joins between them. Each of them opens the drawing it is named in.`

  // The drawing starts fitted to the page, but never smaller than words can be read at: below the
  // floor, scrolling reads better than shrinking, so the fit stops and the sheet scrolls.
  const fit = () => {
    const seen = sheet.current?.clientWidth ?? 0
    const fitted = seen > 0 && layout.width > 0 ? seen / layout.width : 1
    setZoom(Math.max(FIT_FLOOR, Math.min(1, fitted)))
  }
  useEffect(fit, [layout])

  const step = (by: number) => setZoom((at) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((at + by) * 10) / 10)))
  const openParticipant = (one: SystemContext['participants'][number]) => {
    if (one.target && onOpen) onOpen(one.target)
  }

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
          {/* The words of the joins, on chips drawn last, so a line or a box beneath never cuts them.
              They take no pointer, so a chip over a box never steals the box's press. */}
          {layout.edges.map((edge) =>
            edge.labelAt ? (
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
        <IconButton label="Fit the context to the sheet" onClick={fit}>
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
