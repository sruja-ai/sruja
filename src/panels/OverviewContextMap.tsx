import { Maximize, Minus, Plus } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { wrapText } from '../model/text.ts'
import { type ContextLayoutEdge, contextLayoutOf, contextLayoutVerticalOf } from './overviewLayout.ts'
import type { OverviewTarget, SystemContext } from './systemOverview.ts'
import { IconButton } from './IconButton.tsx'
import { renderedTextWidth } from './renderedTextWidth.ts'

/*
 * The context drawing of the overview: the people and apps on one side, the system in the middle,
 * what is outside it on the other, and the drawn joins between them, with their direction. It is a
 * picture, so it says what it shows to a screen reader — and each participant of it is itself the
 * way in: pressing a box opens the drawing it is named in, so nothing is said twice.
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

/** What a participant is, in the words under its name. */
const roleWordsOf = (one: SystemContext['participants'][number]): string => (one.role === 'system' ? ROLE_WORD.system : (one.typeLabel ?? ROLE_WORD[one.role]))

/** The sizes and weights the two texts of a box are set in, as overview.css has them, and the space kept clear on each side of them. */
const NAME_SIZE = 13
const NAME_WEIGHT = 500
const ROLE_SIZE = 12
const ROLE_WEIGHT = 400
const BOX_PAD = 8
/** From one line of a name to the next. */
const NAME_LEADING = 16

/** The picture of who and what surrounds the system, sized to its own drawing. A drawing wider
    than the room it has stands in rows one under another instead, so its words never shrink. */
export function OverviewContextMap({ context, systemName, onOpen }: { context: SystemContext; systemName: string; onOpen?: (target: OverviewTarget) => void }) {
  const [zoom, setZoom] = useState(1)
  const figure = useRef<HTMLElement>(null)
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
  // Measured once per drawing, not each time a box is pointed at.
  const boxTexts = useMemo(() => {
    const nameWidth = renderedTextWidth(NAME_WEIGHT)
    const roleWidth = renderedTextWidth(ROLE_WEIGHT)
    const widths = new Map(layout.nodes.map((node) => [node.id, node.w - 2 * BOX_PAD]))
    return new Map(
      context.participants.map((one) => {
        const room = widths.get(one.id) ?? 0
        const roleWords = roleWordsOf(one)
        return [one.id, { nameLines: wrapText(one.name, NAME_SIZE, room, 2, nameWidth), roleLine: wrapText(roleWords, ROLE_SIZE, room, 1, roleWidth)[0] }]
      }),
    )
  }, [context, layout])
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
  const [selection, select] = useState<{ kind: 'join' | 'participant'; id: string } | null>(null)
  const participants = new Map(context.participants.map((one) => [one.id, one]))
  const relations = new Map(context.relations.map((one) => [one.id, one]))
  const participant = selection?.kind === 'participant' ? participants.get(selection.id) : undefined
  const join = selection?.kind === 'join' ? relations.get(selection.id) : undefined
  const direct = (edge: ContextLayoutEdge) => edge.from === participant?.id || edge.to === participant?.id
  const name = (id: string) => participants.get(id)?.name ?? id
  const describe = ({ from, to, label }: SystemContext['relations'][number]) => `From ${name(from)} to ${name(to)}${label ? ': ' + label : ''}`
  const chooseJoin = (id: string) => select({ kind: 'join', id })
  const chooseParticipant = (id: string) => select({ kind: 'participant', id })

  useEffect(() => {
    if (!selection) return
    // Handle Escape before the overview's own document listener, even after touch loses focus.
    const clear = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[role="dialog"], .popover')) return
      event.stopPropagation()
      select(null)
    }
    const clearOutside = (event: MouseEvent) => {
      if (figure.current && !event.composedPath().includes(figure.current)) select(null)
    }
    window.addEventListener('keydown', clear, true)
    document.addEventListener('click', clearOutside)
    return () => {
      window.removeEventListener('keydown', clear, true)
      document.removeEventListener('click', clearOutside)
    }
  }, [selection])

  return (
    <figure ref={figure} className="overview-map">
      <div
        className="overview-map__scroll"
        ref={sheet}
        onClick={(event) => {
          if (event.target === event.currentTarget || event.target instanceof SVGSVGElement) select(null)
        }}
      >
        <svg
          className="overview-map__svg"
          width={Math.round(layout.width * zoom)}
          height={Math.round(layout.height * zoom)}
          // At 1×, keep drawing units in CSS pixels even while the SVG resizes between layouts.
          viewBox={zoom === 1 ? undefined : `0 0 ${layout.width} ${layout.height}`}
          role="group"
          aria-label={said}
        >
          <defs>
            <marker id="overview-map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path className="overview-map__arrow" d="M 0 1 L 9 5 L 0 9 z" />
            </marker>
          </defs>
          {layout.edges.map((edge) => (
            <path
              key={edge.id}
              className={`overview-map__join${join?.id === edge.id || direct(edge) ? ' is-active' : join || participant ? ' is-quiet' : ''}`}
              d={pathOf(edge)}
              markerEnd="url(#overview-map-arrow)"
            />
          ))}
          {layout.edges.map((edge) => (
            <path
              key={`${edge.id}:ask`}
              className="overview-map__hit"
              d={pathOf(edge)}
              tabIndex={0}
              role="button"
              aria-label={describe(relations.get(edge.id)!)}
              aria-pressed={join?.id === edge.id}
              onFocus={() => chooseJoin(edge.id)}
              onMouseEnter={() => chooseJoin(edge.id)}
              onClick={() => chooseJoin(edge.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  chooseJoin(edge.id)
                }
              }}
            />
          ))}
          {layout.nodes.map((node) => {
            const one = participants.get(node.id)
            if (!one) return null
            const kind = one.unconnected
              ? 'overview-map__box is-alone'
              : one.indirect
                ? 'overview-map__box is-indirect'
                : one.role === 'system'
                  ? 'overview-map__box is-system'
                  : 'overview-map__box'
            const roleWords = roleWordsOf(one)
            const said = `${one.name}, ${roleWords}${one.indirect ? ', reached through another' : ''}${one.unconnected ? ', drawn with no connection' : ''}`
            const { nameLines, roleLine } = boxTexts.get(node.id)!
            const firstLineY = node.h / 2 - (nameLines.length < 2 ? 4 : 12)
            return (
              <g
                key={node.id}
                transform={`translate(${node.x} ${node.y})`}
                className={participant?.id === node.id ? 'overview-map__group is-active' : 'overview-map__group'}
                onFocus={() => chooseParticipant(node.id)}
                onMouseEnter={() => chooseParticipant(node.id)}
                tabIndex={0}
                role="button"
                aria-label={one.target && onOpen ? `${said}. Open it` : said}
                aria-pressed={participant?.id === node.id}
                onClick={() => {
                  chooseParticipant(node.id)
                  openParticipant(one)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    chooseParticipant(node.id)
                    openParticipant(one)
                  }
                }}
              >
                <rect className={kind} width={node.w} height={node.h} rx={8} />
                <text className="overview-map__name" x={node.w / 2} y={firstLineY} textAnchor="middle">
                  {nameLines.length < 2
                    ? nameLines[0]
                    : nameLines.map((line, at) => (
                        <Fragment key={at}>
                          {at > 0 && ' '}
                          <tspan x={node.w / 2} y={firstLineY + at * NAME_LEADING}>
                            {line}
                          </tspan>
                        </Fragment>
                      ))}
                </text>
                {/* Without a space between them, the two lines are read as one run-on word, which the accessible name does not contain. */}
                {' '}
                <text className="overview-map__role" x={node.w / 2} y={node.h / 2 + (nameLines.length < 2 ? 16 : 21)} textAnchor="middle">
                  {roleLine}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
      <div className="overview-map__tools">
        <select
          name="context-participant"
          aria-label="Show connections for a participant"
          value={participant?.id ?? ''}
          onChange={(event) => {
            if (event.target.value) chooseParticipant(event.target.value)
            else select(null)
          }}
        >
          <option value="">All participants</option>
          {layout.nodes.map((node) => (
            <option key={node.id} value={node.id}>
              {name(node.id)}
            </option>
          ))}
        </select>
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
      <figcaption className={join || participant ? 'overview-map__details' : 'overview-map__details is-hint'} aria-live="polite" aria-atomic="true">
        {join ? (
          <span className="overview-map__words">{describe(join)}</span>
        ) : participant ? (
          <>
            <strong>{participant.name}</strong>
            {layout.edges.filter(direct).map((edge) => (
              <button
                key={edge.id}
                type="button"
                onClick={() => {
                  chooseJoin(edge.id)
                  sheet.current?.querySelectorAll<SVGPathElement>('.overview-map__hit')[layout.edges.indexOf(edge)]?.focus({ preventScroll: true })
                }}
              >
                {describe(relations.get(edge.id)!)}
              </button>
            ))}
            {!layout.edges.some(direct) && ' has no direct connections.'}
          </>
        ) : (
          'Select a line to read its details or choose a participant to see its connections.'
        )}
      </figcaption>
    </figure>
  )
}

function pathOf({ points, control }: ContextLayoutEdge): string {
  const coords = points.map((point) => `${point.x},${point.y}`)
  return control ? `M${coords[0]} Q${control.x},${control.y} ${coords[1]}` : `M${coords.join(' L')}`
}
