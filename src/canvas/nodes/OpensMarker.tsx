import { useViewportStore } from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useDiagrams, useDiagramsKept } from '../../state/diagrams.ts'
import { openFromMarker } from '../../state/playback.ts'
import { isStandIn, standInRef } from '../../model/standIn.ts'
import { beneathOf, levelsAbove, packsOf } from '../../state/peek.ts'
import { factsOf } from '../../io/systemMap.ts'
import { usePacksReady } from '../../state/packsReady.ts'
import { useDiagram } from '../../state/store.ts'
import { childOfBlock } from '../../io/systems.ts'
import { showMarks } from '../../state/reviewMarks.ts'
import { useUi } from '../../state/ui.ts'
import { OpensIcon } from '../icons.tsx'
import { MARK_SIZE, markAsideOf, markScaleWithin } from '../markSize.ts'
import type { BadgeReach } from '../routing.ts'
import { PeekCard } from '../../panels/PeekCard.tsx'
import { LONG_PRESS, PEEK_DELAY } from '../../state/peek.ts'
import type { CSSProperties } from 'react'

/**
 * The mark on a block or a group that opens another diagram. It says so at a glance, and a click
 * opens that diagram. One whose diagram is not in this browser is drawn hollow, and says where it
 * meant to go. On a block it hangs on the bottom corner, so it takes no room from the words; the
 * canvas lets it grow past its drawn size where the zoom runs out, kept within the block it hangs
 * on — where the block is short, that gives up the legibility floor rather than swallow the words.
 * While the talk is in another diagram, only one on the way back does anything: any other is drawn quiet.
 * It also says how many levels lie beneath; and what is there shows in a card, whether the pointer
 * rests on the marker (a mouse or a pen hovers; a touch never does), Space is pressed with the block
 * selected, or a touch — or a pen — holds the marker still (N.2b). The marker is reached by the
 * keys, so the Space way is open to a keyboard alone.
 */
export function OpensMarker({ id, corner = false, reaches }: { id: string; corner?: boolean; reaches?: readonly BadgeReach[] }) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const standIn = isStandIn(node ?? { standIn: undefined })
  const ref = standInRef(node ?? { standIn: undefined })
  const listing = useDiagrams((state) => state.listing)
  const trail = useDiagrams((state) => state.trail)
  const missingOriginals = useDiagrams((state) => state.missingOriginals)
  const originalGone = (missingOriginals ?? []).includes(id)
  const away = useUi((state) => state.presenting?.away ?? null)
  const zoom = useViewportStore((state) => state.transform[2])
  // How tall and wide the block it hangs on is drawn, so the mark keeps within it at a far-out zoom.
  const height = useDiagram((state) => state.model.layout[id]?.h)
  const width = useDiagram((state) => state.model.layout[id]?.w)
  // One card at a time is the store's own keeping: whatever way asked for it, the same slot answers.
  const peeking = useUi((state) => state.peekBlock === id)
  const wrap = useRef<HTMLSpanElement>(null)
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null)
  const press = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A long press asked for the card, so the lift that follows must not open the diagram as a tap would.
  const longPressed = useRef(false)
  // The one show every way in goes through — a rest of the pointer, the Space key, the long press.
  const showPeek = useCallback(() => useUi.getState().restOnMarker(id), [id])
  // Stable, so the peek card is not remounted (and does not steal focus) on every redraw of the marker.
  const closePeek = useCallback(() => {
    if (rest.current) clearTimeout(rest.current)
    if (press.current) clearTimeout(press.current)
    useUi.getState().leaveMarker(id)
  }, [id])

  useEffect(() => {
    return () => {
      if (rest.current) clearTimeout(rest.current)
      if (press.current) clearTimeout(press.current)
      useUi.getState().leaveMarker(id)
    }
  }, [id])

  // A press away from the marker closes the card, as moving away does for the pointer's.
  useEffect(() => {
    if (!peeking) return
    const onAway = (event: PointerEvent) => {
      if (event.target instanceof Element && wrap.current && !wrap.current.contains(event.target)) closePeek()
    }
    document.addEventListener('pointerdown', onAway, true)
    return () => document.removeEventListener('pointerdown', onAway, true)
  }, [peeking, closePeek])

  // What this marker opens: a stand-in opens the diagram it is drawn in full in; any other block opens
  // the diagram that is the inside of it (the change, systems).
  const openId = useDiagrams((state) => state.id)
  const kept = useDiagramsKept()
  const insideId = useMemo(() => childOfBlock(openId, id, kept)?.id, [openId, id, kept])
  const opens = standIn ? node?.opens : insideId
  // The named views of the block that are kept here, in the order the file gave (roadmap #199).
  const views = useMemo(() => (node?.views ?? []).filter((view) => kept.some((diagram) => diagram.id === view.diagram)), [node, kept])

  // The packs being all here is part of what this marker says (the PR #135 review): a marker that
  // spoke before its diagram's pack arrived says it all again when the pack arrives.
  const packsReady = usePacksReady()
  // How many levels and questions lie beneath this marker (spec 19, N.2b). Worked out once per
  // marker — and once more when the packs arrive, for the questions beneath are among them. A stand-in
  // refers up, to the diagram its original is drawn in full, and has nothing beneath it to speak of.
  const beneath = useMemo(() => {
    void packsReady
    return opens === undefined || standIn ? null : beneathOf(kept, opens)
  }, [opens, standIn, kept, packsReady])
  const above = standIn && opens !== undefined ? levelsAbove(trail, opens) : 0
  // The count on the mark is the opened diagram's own open questions, and nothing more: not the
  // total of everything beneath it, and not a number when there is nothing to count. Read from the
  // one diagram, under the packs it is drawn with, and cached there.
  const child = useMemo(() => (opens === undefined || standIn ? undefined : kept.find((one) => one.id === opens)), [opens, standIn, kept])
  const marked = useUi(showMarks)
  const count = useMemo(() => {
    void packsReady
    return !marked || child === undefined ? 0 : factsOf(child, packsOf).questions
  }, [child, packsReady, marked])

  if (opens === undefined && views.length === 0) return null

  const target = listing.find((diagram) => diagram.id === (opens ?? views[0]?.diagram))
  // A block whose only ways in are named views has no inside to open in one step: its press asks for
  // the card, so the mark says that rather than naming the first view as if it opened it (roadmap #199).
  const viewsOnly = opens === undefined && views.length > 0
  // A stand-in is drawn in full where it came from; any other block has a diagram that says more about it.
  // When that original is gone, the mark is hollow, as a diagram that is no longer kept is.
  const hollow = !target || (standIn && (originalGone || (ref !== undefined && !target)))
  const said = standIn ? `Drawn in full in "${target?.name}"` : viewsOnly ? `Named views: ${views.map((view) => view.label).join(', ')}` : `Opens "${target?.name}"`
  // The talk goes one diagram deep: in one it has gone into, a marker that opens one further on does nothing.
  const still = away !== null && !trail.some((stop) => stop.diagram === opens)
  const levels =
    beneath && beneath.levels > 0 ? `${beneath.levels} ${beneath.levels === 1 ? 'level' : 'levels'} beneath` : null
  const questions = marked && beneath && beneath.questions > 0 ? `${beneath.questions} open` : null
  const aboveWords = above > 0 ? `${above} ${above === 1 ? 'level' : 'levels'} above` : null
  // The mark's own scale: the counter-scale the zoom asks for, kept within the block it hangs on.
  const shown = count > 99 ? '99+' : String(count)
  const span = count > 0 ? 22 + 8 * shown.length : MARK_SIZE
  const scale = corner ? markScaleWithin(zoom, height ?? Infinity, width ?? Infinity, span) : 1
  // A connection's question badge standing where the mark hangs takes the mark's click: the mark
  // steps left of it. The step is worked out at this zoom, from where the badges stand and how
  // large the mark is drawn now; with none in the way, the mark keeps the place the styles give it.
  const aside =
    corner && reaches !== undefined && width !== undefined
      ? markAsideOf(reaches, width, node?.locked === true, scale, span)
      : undefined

  return (
    <span
      className="opens-marker-wrap"
      ref={wrap}
      // The mark's own scale is told to the styles on the wrapper, where both its room to press and
      // the locked step left of the chip read it; the step aside for a connection there as well.
      style={
        corner
          ? ({ '--mark-scale': scale, '--mark-aside': aside === undefined ? undefined : `${aside}px` } as CSSProperties)
          : undefined
      }
      // The rest is a hovering pointer's way in, and only a mouse or a pen hovers: a pen goes where
      // a mouse goes. A touch never rests — its card would race the hold it is meant to wait for,
      // and a jitter's lift would then close the card and open the diagram in one, the very thing
      // the hold exists to keep from happening. A touch asks by holding, and that alone.
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return
        if (rest.current) clearTimeout(rest.current)
        if (!peeking) rest.current = setTimeout(showPeek, PEEK_DELAY)
      }}
      // A touch leaves as it lifts, which must not take the long press's card away. A mouse or a pen
      // that goes off the marker takes its card with it; a pen's leave also comes at its lift, so
      // what a pen holds shows only while it is held.
      onPointerLeave={(event) => {
        if (event.pointerType === 'touch') return
        // A diagonal move to a shifted preview can briefly cross the canvas.
        if (peeking && event.pointerType === 'mouse') rest.current = setTimeout(closePeek, 180)
        else closePeek()
      }}
    >
      <button
        type="button"
        className={[hollow ? 'opens-marker opens-marker--missing' : 'opens-marker', still && 'opens-marker--still', corner && 'opens-marker--corner', 'nodrag']
          .filter(Boolean)
          .join(' ')}
        tabIndex={0}
        aria-haspopup={viewsOnly ? 'dialog' : undefined}
        aria-expanded={viewsOnly ? peeking : undefined}
        aria-label={
          !target
            ? 'The diagram this opens is not in this browser'
            : standIn
              ? originalGone
                ? `The block this stands for is no longer in "${target.name}"`
                : `Go to the diagram where "${node?.name ?? id}" is drawn in full, "${target.name}"${aboveWords ? `, ${aboveWords}` : ''}`
              : viewsOnly
                ? `Show named views for "${node?.name ?? id}"`
                : count > 0
                  ? `Open "${target.name}", ${count} open question${count === 1 ? '' : 's'}`
                  : `Open "${target.name}"`
        }
        // Drawn about a point 10 units from the right, so the steps the styles give its wrapper keep its top edge and its
        // right edge where they were at 100% however much it is enlarged, with the rest hanging below
        // the block; and never drawn larger than the block it sits on allows, so at a far-out zoom it
        // cannot swallow the block it stands on. The mark's own scale is told to the wrapper, so the
        // room to press and the steps divide by both scales and stay the hand's breadth the styles
        // promise.
        style={corner ? { transform: `scale(${scale})`, width: span } : undefined}
        title={
          still
            ? 'While presenting, use Next or Back to leave this diagram.'
            : !target
              ? 'The diagram this opens is not in this browser. It may have been removed, or came from a file saved on its own.'
              : standIn && originalGone
                ? `The block this stands for is no longer drawn in full in "${target.name}". The name shown is the last one it had.`
                : [said, standIn ? aboveWords : levels, standIn ? null : questions].filter(Boolean).join(' · ')
        }
        // A touch — or a pen — that holds the marker still asks for the card; a move or a lift before
        // it has shown cancels it. A mouse is never armed: held half a second it is only a slow
        // click, and its lift must open the diagram rather than be swallowed by a hold that never
        // was. The flag is cleared however the pointer came, so no hold left over from a cancelled
        // touch can eat the next click either.
        onPointerDown={(event) => {
          longPressed.current = false
          if (event.pointerType === 'mouse') return
          if (press.current) clearTimeout(press.current)
          press.current = setTimeout(() => {
            longPressed.current = true
            showPeek()
          }, LONG_PRESS)
        }}
        onPointerMove={() => {
          if (press.current) clearTimeout(press.current)
        }}
        onPointerCancel={() => {
          if (press.current) clearTimeout(press.current)
        }}
        // The hold's timer is over once the pointer lifts. The rest needs no lifting of its own: it
        // arms only for a pointer that hovers, and a touch never arms it.
        onPointerUp={() => {
          if (press.current) clearTimeout(press.current)
        }}
        // A second press on the marker is the one open its click already made: it must not reach the
        // block beneath, whose own second press opens the child as well.
        onDoubleClick={(event) => {
          event.stopPropagation()
        }}
        onKeyDown={(event) => {
          // Space on the marker the keys reached shows the card, as a rest of the pointer does; Enter alone opens.
          if (event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            showPeek()
          }
        }}
        onKeyUp={(event) => {
          // The rise of the key is where an engine lights a button's click; holding it quiet here
          // settles Firefox the same way the press above settles the rest.
          if (event.key === ' ') event.preventDefault()
        }}
        // The block under it must not also take the click.
        onClick={(event) => {
          event.stopPropagation()
          // The long press asked for the card, not for the diagram: its lift is met by the swallow
          // first, so it leaves the card standing and does not open the diagram in its place.
          if (longPressed.current) {
            longPressed.current = false
            return
          }
          // A block whose only ways in are named views has no inside to open in one step: its card is
          // the menu (roadmap #199).
          if (insideId === undefined && views.length > 0) {
            showPeek()
            return
          }
          closePeek()
          openFromMarker(id)
        }}
      >
        <OpensIcon />
        {count > 0 && (
          <span className="opens-marker__counts" aria-hidden="true">
            {shown}
          </span>
        )}
      </button>
      {peeking && (opens !== undefined || views.length > 0) && (
        <PeekCard blockId={id} blockName={node?.name ?? ''} insideId={opens} views={views} onClose={closePeek} />
      )}
    </span>
  )
}
