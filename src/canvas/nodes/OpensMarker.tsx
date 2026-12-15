import { useViewportStore } from '@xyflow/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDiagrams, diagramsKept } from '../../state/diagrams.ts'
import { openFromMarker } from '../../state/playback.ts'
import { isStandIn, standInRef } from '../../model/standIn.ts'
import { beneathOf } from '../../state/peek.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { OpensIcon } from '../icons.tsx'
import { markScale } from '../markSize.ts'
import { PeekCard, PEEK_DELAY } from '../../panels/PeekCard.tsx'

/**
 * The mark on a block or a group that opens another diagram. It says so at a glance, and a click
 * opens that diagram. One whose diagram is not in this browser is drawn hollow, and says where it
 * meant to go. On a block it hangs on the bottom corner, so it takes no room from the words; and
 * it is never drawn smaller than it can be made out, however far out the canvas is zoomed. While
 * the talk is in another diagram, only one on the way back does anything: any other is drawn quiet.
 * It also says how many levels lie beneath, and a rest of the pointer shows what is there (N.2b).
 */
export function OpensMarker({ id, corner = false }: { id: string; corner?: boolean }) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const opens = node?.opens
  const standIn = isStandIn(node ?? { standIn: undefined })
  const ref = standInRef(node ?? { standIn: undefined })
  const listing = useDiagrams((state) => state.listing)
  const trail = useDiagrams((state) => state.trail)
  const missingOriginals = useDiagrams((state) => state.missingOriginals)
  const originalGone = (missingOriginals ?? []).includes(id)
  const away = useUi((state) => state.presenting?.away ?? null)
  const zoom = useViewportStore((state) => state.transform[2])
  const [peeking, setPeeking] = useState(false)
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (rest.current) clearTimeout(rest.current)
    }
  }, [])

  // How many levels and questions lie beneath this marker (spec 19, N.2b). Worked out once per marker.
  const beneath = useMemo(() => (opens === undefined ? null : beneathOf(diagramsKept(), opens)), [opens, listing])

  if (opens === undefined) return null

  const target = listing.find((diagram) => diagram.id === opens)
  // A stand-in is drawn in full where it came from; any other block has a diagram that says more about it.
  // When that original is gone, the mark is hollow, as a diagram that is no longer kept is.
  const hollow = !target || (standIn && (originalGone || (ref !== undefined && !target)))
  const said = standIn ? `Drawn in full in "${target?.name}"` : `Opens "${target?.name}"`
  // The talk goes one diagram deep: in one it has gone into, a marker that opens one further on does nothing.
  const still = away !== null && !trail.some((stop) => stop.diagram === opens)
  const levels =
    beneath && beneath.levels > 0 ? `${beneath.levels} ${beneath.levels === 1 ? 'level' : 'levels'} beneath` : null
  const questions = beneath && beneath.questions > 0 ? `${beneath.questions} open` : null

  return (
    <span
      className="opens-marker-wrap"
      onPointerEnter={() => {
        if (rest.current) clearTimeout(rest.current)
        rest.current = setTimeout(() => setPeeking(true), PEEK_DELAY)
      }}
      onPointerLeave={() => {
        if (rest.current) clearTimeout(rest.current)
        setPeeking(false)
      }}
    >
      <button
        type="button"
        className={[hollow ? 'opens-marker opens-marker--missing' : 'opens-marker', still && 'opens-marker--still', corner && 'opens-marker--corner', 'nodrag']
          .filter(Boolean)
          .join(' ')}
        aria-label={
          !target
            ? 'The diagram this opens is not in this browser'
            : standIn
              ? originalGone
                ? `The block this stands for is no longer in "${target.name}"`
                : `Go to the diagram where this is drawn in full, "${target.name}"`
              : `Open the diagram "${target.name}"`
        }
        // Drawn about its middle, so it stays on the corner however much it is enlarged.
        style={corner ? { transform: `scale(${markScale(zoom)})` } : undefined}
        title={
          still
            ? 'While presenting, use Next or Back to leave this diagram.'
            : !target
              ? 'The diagram this opens is not in this browser. It may have been removed, or came from a file saved on its own.'
              : standIn && originalGone
                ? `The block this stands for is no longer drawn in full in "${target.name}". The name shown is the last one it had.`
                : [said, levels, questions].filter(Boolean).join(' · ')
        }
        // The block under it must not also take the click.
        onClick={(event) => {
          event.stopPropagation()
          if (rest.current) clearTimeout(rest.current)
          setPeeking(false)
          openFromMarker(id)
        }}
      >
        <OpensIcon />
        {(levels || questions) && (
          <span className="opens-marker__counts" aria-hidden="true">
            {levels ? `${beneath!.levels}L` : ''}
            {levels && questions ? ' ' : ''}
            {questions ? beneath!.questions : ''}
          </span>
        )}
      </button>
      {peeking && opens !== undefined && (
        <PeekCard
          opensId={opens}
          onClose={() => {
            if (rest.current) clearTimeout(rest.current)
            setPeeking(false)
          }}
        />
      )}
    </span>
  )
}
