import { useViewportStore } from '@xyflow/react'
import { useDiagrams } from '../../state/diagrams.ts'
import { openFromMarker } from '../../state/playback.ts'
import { isStandIn, standInRef } from '../../model/standIn.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { OpensIcon } from '../icons.tsx'
import { markScale } from '../markSize.ts'

/**
 * The mark on a block or a group that opens another diagram. It says so at a glance, and a click
 * opens that diagram. One whose diagram is not in this browser is drawn hollow, and says where it
 * meant to go. On a block it hangs on the bottom corner, so it takes no room from the words; and
 * it is never drawn smaller than it can be made out, however far out the canvas is zoomed. While
 * the talk is in another diagram, only one on the way back does anything: any other is drawn quiet.
 */
export function OpensMarker({ id, corner = false }: { id: string; corner?: boolean }) {
  const opens = useDiagram((state) => state.model.nodes.find((node) => node.id === id)?.opens)
  const standInNode = useDiagram((state) => state.model.nodes.find((node) => node.id === id))
  const standIn = isStandIn(standInNode ?? { standIn: undefined })
  const ref = standInRef(standInNode ?? { standIn: undefined })
  const listing = useDiagrams((state) => state.listing)
  const originalGone = useDiagrams((state) => (state.missingOriginals ?? []).includes(id))
  const trail = useDiagrams((state) => state.trail)
  const away = useUi((state) => state.presenting?.away ?? null)
  const zoom = useViewportStore((state) => state.transform[2])
  if (opens === undefined) return null

  const target = listing.find((diagram) => diagram.id === opens)
  // A stand-in is drawn in full where it came from; any other block has a diagram that says more about it.
  // When that original is gone, the mark is hollow, as a diagram that is no longer kept is.
  const hollow = !target || (standIn && (originalGone || (ref !== undefined && !target)))
  const said = standIn ? `Drawn in full in "${target?.name}"` : `Opens "${target?.name}"`
  // The talk goes one diagram deep: in one it has gone into, a marker that opens one further on does nothing.
  const still = away !== null && !trail.some((stop) => stop.diagram === opens)
  return (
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
              : said
      }
      // The block under it must not also take the click.
      onClick={(event) => {
        event.stopPropagation()
        openFromMarker(id)
      }}
    >
      <OpensIcon />
    </button>
  )
}
