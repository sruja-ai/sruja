import { LINK_WORDS, WORDS_MARGIN } from './routing.ts'
import type { Rect } from '../model/groups.ts'

/** How much of the canvas beyond the outermost blocks the lines of connections may be drawn in. */
const CUT_MARGIN = 200

/** The mask that cuts every connection's line under the words on it, wherever on the canvas it is drawn. It shows nothing itself. */
export function LinkWordsCut({ over, words, id = LINK_WORDS }: { id?: string; over: Rect | undefined; words: readonly Rect[] }) {
  // A mask lets a line through wherever it is white and cuts it wherever it is black, but only
  // inside its own bounds. So the bounds are the whole diagram, with room to spare.
  if (!over || words.length === 0) return null
  const x = over.x - CUT_MARGIN
  const y = over.y - CUT_MARGIN
  const w = over.w + 2 * CUT_MARGIN
  const h = over.h + 2 * CUT_MARGIN
  return (
    <svg className="canvas__words" aria-hidden="true">
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x={x} y={y} width={w} height={h}>
          <rect x={x} y={y} width={w} height={h} fill="white" />
          {words.map((word, at) => (
            <rect key={at} x={word.x - WORDS_MARGIN} y={word.y - WORDS_MARGIN} width={word.w + 2 * WORDS_MARGIN} height={word.h + 2 * WORDS_MARGIN} fill="black" />
          ))}
        </mask>
      </defs>
    </svg>
  )
}
