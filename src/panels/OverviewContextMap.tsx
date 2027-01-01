import { Frame, Maximize, Minus, Plus } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { wrapText } from '../model/text.ts'
import { type ContextLayoutEdge, contextLayoutOf, contextLayoutVerticalOf, fitOf } from './overviewLayout.ts'
import { badgeAt, bundleIdOfJoin, bundlesOf, NARROW_SHEET, ownEcho, settleZoom, sheetRoomOf, stepZoom, type JoinBundle } from './overviewContextDrawing.ts'
import type { OverviewTarget, SystemContext } from './systemOverview.ts'
import { IconButton } from './IconButton.tsx'
import { renderedTextWidth } from './renderedTextWidth.ts'
import './overviewContextMap.css'

/*
 * The context drawing of the overview: the people and apps on one side, the system in the middle,
 * what is outside it on the other, and the drawn joins between them, with their direction. Joins
 * that run the same way share one line with a count, and the words of each stand in the list under
 * the map; choosing a participant or a line shows those joins here, while an explicit control opens
 * the drawing a participant is named in. The drawing fits its sheet as the sheet and the topology
 * move, so a change never leaves the reader staring at a cropped corner.
 */

const ZOOM_STEP = 0.2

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

/** What the reader has asked the map to hold onto, or is only passing over. */
type Ask = { kind: 'join' | 'participant'; id: string }

/** The picture of who and what surrounds the system, sized to its own drawing. A drawing wider
    than the room it has stands in rows one under another instead, so its words never shrink. */
export function OverviewContextMap({ context, systemName, onOpen }: { context: SystemContext; systemName: string; onOpen?: (target: OverviewTarget) => void }) {
  const [zoom, setZoom] = useState(1)
  const figure = useRef<HTMLElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  // Joins that run the same way share one drawn line, with a count; the join that runs back the
  // other way keeps a line of its own, so a pair reads as the two ways it runs.
  const bundles = useMemo(() => bundlesOf(context.relations), [context])
  const bundleOf = useMemo(() => bundleIdOfJoin(bundles), [bundles])
  const bundleById = useMemo(() => new Map(bundles.map((bundle) => [bundle.id, bundle])), [bundles])
  const bundled = useMemo(() => bundles.map(({ id, from, to, joins }) => ({ id, from, to, label: joins[0]!.label })), [bundles])
  const horizontal = useMemo(() => contextLayoutOf(context.participants, bundled), [context, bundled])
  // When the wide drawing does not fit the room it has, the same participants and joins stand in
  // rows one under another, wrapped to the room's width.
  const vertical = useMemo(
    () => (room.width > 0 && horizontal.width > room.width ? contextLayoutVerticalOf(context.participants, bundled, room.width) : null),
    [context, room.width, horizontal.width, bundled],
  )
  const layout = vertical ?? horizontal
  // Measured once per drawing, not each time a box is pointed at.
  const boxTexts = useMemo(() => {
    const nameWidth = renderedTextWidth(NAME_WEIGHT)
    const roleWidth = renderedTextWidth(ROLE_WEIGHT)
    const widths = new Map(layout.nodes.map((node) => [node.id, node.w - 2 * BOX_PAD]))
    return new Map(
      context.participants.map((one) => {
        const space = widths.get(one.id) ?? 0
        const roleWords = roleWordsOf(one)
        return [one.id, { nameLines: wrapText(one.name, NAME_SIZE, space, 2, nameWidth), roleLine: wrapText(roleWords, ROLE_SIZE, space, 1, roleWidth)[0] }]
      }),
    )
  }, [context, layout])
  const people = context.participants.filter((one) => one.role === 'person' || one.role === 'client').length
  const outside = context.participants.filter((one) => one.role === 'external').length
  const said = `${context.participants.length} around ${systemName}: ${people} people or apps, ${outside} outside, with the drawn joins between them. Choose one to see its connections.`

  const measureRoom = useCallback((seen: HTMLDivElement) => {
    const rect = seen.getBoundingClientRect()
    const style = getComputedStyle(seen)
    return sheetRoomOf({
      width: rect.width,
      height: rect.height,
      borderX: (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0),
      borderY: (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0),
      padX: (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0),
      padY: (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0),
      maxHeight: parseFloat(style.maxHeight),
      borderBox: style.boxSizing === 'border-box',
    })
  }, [])

  useEffect(() => {
    const seen = sheet.current
    if (!seen || typeof ResizeObserver !== 'function') return
    const watch = new ResizeObserver(() => {
      const next = measureRoom(seen)
      setRoom((prev) => (prev.width === next.width && prev.height === next.height ? prev : next))
    })
    watch.observe(seen)
    return () => watch.disconnect()
  }, [measureRoom])

  // A new topology takes the fit of the whole drawing — its own size on a narrow sheet, so the
  // words stay readable and the lines reliable to tap, with Fit there for who wants it all at once.
  // A moved room only tightens the zoom it already has, and a measurement that merely follows the
  // drawing at the zoom it is shown at is the fit answering itself, never a reason to move it.
  const topology = useRef(layout)
  const lastRoom = useRef(room)
  useEffect(() => {
    const changed = topology.current !== layout
    topology.current = layout
    const widthMoved = lastRoom.current.width !== room.width
    lastRoom.current = room
    setZoom((at) => {
      if (!changed && ownEcho(widthMoved, room.height, Math.round(layout.height * at))) return at
      return settleZoom(changed, at, fitOf(room, layout), room.width > 0 && room.width < NARROW_SHEET)
    })
  }, [layout, room])

  // The sheet is centred on what it shows, after the zoom a change settled on.
  useEffect(() => {
    const seen = sheet.current
    if (!seen) return
    seen.scrollTo({ left: (seen.scrollWidth - seen.clientWidth) / 2, top: (seen.scrollHeight - seen.clientHeight) / 2 })
  }, [zoom, layout])

  const step = (by: number) => setZoom((at) => stepZoom(at, by))
  // What a click or the keyboard chose stays chosen; what the pointer only skims over lasts while
  // the pointer is on it, so a hover never takes what an explicit choice put there.
  const [selected, choose] = useState<Ask | null>(null)
  const [previewed, preview] = useState<Ask | null>(null)
  const [openBundle, setOpenBundle] = useState<string | null>(null)
  // Touch browsers can synthesize a mouse entry when scrolling a shape under the last tap.
  const hover = (pointer: string, ask: Ask) => {
    if (pointer === 'mouse' && window.matchMedia('(any-hover: hover)').matches) preview(ask)
  }
  const shown = previewed ?? selected
  // Stable while the drawing stands, so the listeners below need not be reattached for it.
  const settleOn = useCallback((ask: Ask | null) => {
    choose(ask)
    preview(null)
    setOpenBundle(ask?.kind === 'join' ? bundleOf.get(ask.id)! : null)
  }, [bundleOf])
  const participants = new Map(context.participants.map((one) => [one.id, one]))
  const participant = shown?.kind === 'participant' ? participants.get(shown.id) : undefined
  const bundle = shown?.kind === 'join' ? bundleById.get(bundleOf.get(shown.id)!) : undefined
  const activeEdge = bundle ? bundle.id : undefined
  const direct = (edge: ContextLayoutEdge) => edge.from === participant?.id || edge.to === participant?.id
  const name = (id: string) => participants.get(id)?.name ?? id
  const describe = ({ from, to, label }: SystemContext['relations'][number]) => `From ${name(from)} to ${name(to)}${label ? ': ' + label : ''}`
  const describeBundle = (one: JoinBundle) =>
    one.joins.length === 1 ? describe(one.joins[0]!) : `From ${name(one.from)} to ${name(one.to)}, ${one.joins.length} joins`
  const chooseJoin = (id: string) => settleOn({ kind: 'join', id })
  const chooseParticipant = (id: string) => settleOn({ kind: 'participant', id })
  const joinsOf = layout.edges.filter(direct).map((edge) => bundleById.get(edge.id)!)

  useEffect(() => {
    if (!selected) return
    // Handle Escape before the overview's own document listener, even after touch loses focus.
    const clear = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[role="dialog"], .popover')) return
      event.stopPropagation()
      settleOn(null)
    }
    const clearOutside = (event: MouseEvent) => {
      if (figure.current && !event.composedPath().includes(figure.current)) settleOn(null)
    }
    window.addEventListener('keydown', clear, true)
    document.addEventListener('click', clearOutside)
    return () => {
      window.removeEventListener('keydown', clear, true)
      document.removeEventListener('click', clearOutside)
    }
  }, [selected, settleOn])

  return (
    <figure ref={figure} className="overview-map">
      <div
        className="overview-map__scroll"
        ref={sheet}
        onClick={(event) => {
          if (event.target === event.currentTarget || event.target instanceof SVGSVGElement) settleOn(null)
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
          {layout.edges.map((edge) => {
            const drawn = bundleById.get(edge.id)!
            const at = badgeAt(edge)
            return (
              <Fragment key={edge.id}>
                <path
                  className={`overview-map__join${activeEdge === edge.id || direct(edge) ? ' is-active' : activeEdge || participant ? ' is-quiet' : ''}`}
                  d={pathOf(edge)}
                  markerEnd="url(#overview-map-arrow)"
                />
                {drawn.joins.length > 1 && (
                  <g className="overview-map__count" transform={`translate(${at.x} ${at.y})`}>
                    <circle r={9} />
                    <text textAnchor="middle" dominantBaseline="central">
                      {drawn.joins.length}
                    </text>
                  </g>
                )}
              </Fragment>
            )
          })}
          {layout.edges.map((edge) => (
            <path
              key={`${edge.id}:ask`}
              className="overview-map__hit"
              d={pathOf(edge)}
              tabIndex={0}
              role="button"
              aria-label={describeBundle(bundleById.get(edge.id)!)}
              aria-pressed={activeEdge === edge.id}
              onFocus={() => chooseJoin(edge.id)}
              onPointerEnter={(event) => hover(event.pointerType, { kind: 'join', id: edge.id })}
              onPointerLeave={() => preview(null)}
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
            const spoken = `${one.name}, ${roleWords}${one.indirect ? ', reached through another' : ''}${one.unconnected ? ', drawn with no connection' : ''}`
            const { nameLines, roleLine } = boxTexts.get(node.id)!
            const firstLineY = node.h / 2 - (nameLines.length < 2 ? 4 : 12)
            return (
              <g
                key={node.id}
                transform={`translate(${node.x} ${node.y})`}
                className={participant?.id === node.id ? 'overview-map__group is-active' : 'overview-map__group'}
                onFocus={() => chooseParticipant(node.id)}
                onPointerEnter={(event) => hover(event.pointerType, { kind: 'participant', id: node.id })}
                onPointerLeave={() => preview(null)}
                tabIndex={0}
                role="button"
                aria-label={`${spoken}. Activate to show its connections.`}
                aria-pressed={participant?.id === node.id}
                onClick={() => chooseParticipant(node.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    chooseParticipant(node.id)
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
            else settleOn(null)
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
        <IconButton
          label="Fit the context to its sheet"
          onClick={() => {
            const current = sheet.current ? measureRoom(sheet.current) : room
            setRoom((prev) => (prev.width === current.width && prev.height === current.height ? prev : current))
            setZoom(fitOf(current, layout))
          }}
        >
          <Maximize size={16} />
        </IconButton>
        <IconButton label="Actual size of the context" onClick={() => setZoom(1)}>
          <Frame size={16} />
        </IconButton>
      </div>
      <figcaption className={bundle || participant ? 'overview-map__details' : 'overview-map__details is-hint'} aria-live="polite" aria-atomic="true">
        <OverviewMapDetails
          participant={participant}
          bundle={bundle}
          joinsOf={joinsOf}
          describeOf={describe}
          describeBundleOf={describeBundle}
          onOpen={onOpen}
          onChooseJoin={chooseJoin}
          onToggle={() => setOpenBundle((at) => (at ? null : bundle?.id ?? null))}
          open={openBundle === bundle?.id}
          chosen={shown?.kind === 'join' ? shown.id : undefined}
        />
      </figcaption>
    </figure>
  )
}

/** The words under the map: what the chosen line says — or, when several joins share it, the
    expandable list of each — or who the chosen participant is joined to — and, for one that can be
    opened, the way out of the overview to the drawing it is named in. */
export function OverviewMapDetails({ participant, bundle, joinsOf, describeOf, describeBundleOf, onOpen, onChooseJoin, onToggle, open, chosen }: {
  participant?: SystemContext['participants'][number]
  /** The chosen line's bundle, when a line is chosen. */
  bundle?: JoinBundle
  /** The chosen participant's own joins, bundled the way the lines are drawn. */
  joinsOf: readonly JoinBundle[]
  /** Says a join in reading words: from where, to where, saying what. */
  describeOf: (one: SystemContext['relations'][number]) => string
  /** Says a drawn line: its two ends, and how many joins run along it. */
  describeBundleOf: (bundle: JoinBundle) => string
  onOpen?: (target: OverviewTarget) => void
  onChooseJoin?: (id: string) => void
  onToggle?: () => void
  /** Whether the chosen line's list of joins stands open. */
  open?: boolean
  /** The join the sheet is holding onto, when it is one of the list. */
  chosen?: string
}) {
  if (bundle) {
    const { joins } = bundle
    if (joins.length === 1) return <span className="overview-map__words">{describeOf(joins[0]!)}</span>
    return (
      <>
        <span className="overview-map__words">{describeBundleOf(bundle)}.</span>
        <button type="button" className="overview-map__fold" aria-expanded={open === true} onClick={onToggle}>
          {open ? 'Hide the joins' : `Show all ${joins.length} joins`}
        </button>
        {open &&
          joins.map((one) => (
            <button key={one.id} type="button" className="overview-map__join-word" aria-pressed={chosen === one.id} onClick={() => onChooseJoin?.(one.id)}>
              {describeOf(one)}
            </button>
          ))}
      </>
    )
  }
  if (!participant) return 'Select a line to read its details or choose a participant to see its connections.'
  const target = participant.target
  return (
    <>
      <strong>{participant.name}</strong>
      {joinsOf.map((one) => (
        <button key={one.id} type="button" onClick={() => onChooseJoin?.(one.id)}>
          {describeBundleOf(one)}
        </button>
      ))}
      {!joinsOf.length && ' has no direct connections.'}
      {target && onOpen && (
        <button type="button" className="overview-map__open" aria-label={`Open ${participant.name} in its diagram`} onClick={() => onOpen(target)}>
          Open in diagram
        </button>
      )}
    </>
  )
}

function pathOf({ points, control }: ContextLayoutEdge): string {
  const coords = points.map((point) => `${point.x},${point.y}`)
  return control ? `M${coords[0]} Q${control.x},${control.y} ${coords[1]}` : `M${coords.join(' L')}`
}
