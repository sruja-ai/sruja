import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { resizeBlock } from '../../model/ops.ts'
import { storedOf } from '../../model/groups.ts'
import { useDiagram } from '../../state/store.ts'

// Batch height settlements triggered in the same render turn so opening or exiting low zoom on a
// large diagram runs layout routing once instead of once per block.
const pendingHeights = new Map<string, number>()
let flushQueued = false

function flushPendingHeights(): void {
  flushQueued = false
  if (pendingHeights.size === 0) return
  const entries = [...pendingHeights.entries()]
  pendingHeights.clear()
  let next = useDiagram.getState().model
  let changed = false
  for (const [id, height] of entries) {
    if (!next.nodes.some((node) => node.id === id)) continue
    if (next.layout[id]?.h === height) continue
    next = resizeBlock(next, id, { w: storedOf(next, id).w, h: height })
    changed = true
  }
  if (changed) useDiagram.setState({ model: next })
}

function queueSettleBlock(id: string, height: number): void {
  pendingHeights.set(id, height)
  if (!flushQueued) {
    flushQueued = true
    queueMicrotask(flushPendingHeights)
  }
}

/**
 * A block is never shorter than its words, and a note never shorter than its lines. When they
 * need more room than it has, it is made taller at once, before anything is painted. One that is
 * just tall enough for its words keeps following them, so shorter words give a shorter block
 * again; one made taller by hand stays as tall as it was made.
 *
 * `words` changes whenever the words do. `heightOf` says how tall the thing must be for its words
 * as the browser laid them out, which is the height they are given.
 *
 * The words are measured when the thing's own words, or the height stored for it, change, and
 * again whenever the browser reports that the words changed size. Both are needed: the canvas
 * gives a thing its new width in a later step than the one in which its words changed, so the
 * measurement taken at the end of rendering is of the width it had before; and while a thing is
 * being resized by hand its words are already re-wrapped when the drag ends, so nothing changes
 * size then. Nothing is settled in the middle of a drag or a resize, which moves the thing as it
 * pleases until it is let go.
 *
 * Returns the element the words are in, so that it can be measured.
 */
export function useHeightFollow<Element extends HTMLElement>(
  id: string,
  words: unknown,
  heightOf: (measured: number) => number,
  stored: number | undefined,
  renaming: boolean,
): RefObject<Element | null> {
  const before = useRef<{ words: unknown; height: number } | null>(null)
  const element = useRef<Element>(null)
  // What the last rendering said, read whenever the words are measured.
  const latest = useRef({ id, words, heightOf, stored, renaming })
  useLayoutEffect(() => {
    latest.current = { id, words, heightOf, stored, renaming }
  })

  const settle = () => {
    const { id, words, heightOf, stored, renaming } = latest.current
    const box = element.current
    if (!box) return
    // While a name or a note is being written on the canvas, its words are not shown, so there is nothing to measure. Its
    // height is left as it is until its words are back. Zoomed-out overview styling enlarges names for legibility without
    // changing the stored block geometry.
    if (renaming || box.closest('[data-zoom-detail="low"]')) return
    const height = heightOf(box.offsetHeight)
    const was = before.current
    before.current = { words, height }
    if (stored === undefined || Math.abs(stored - height) < 1) return
    // The words changed on a thing that was just tall enough for the old ones: it follows them down as well as up.
    const reworded = was !== null && was.words !== words && Math.abs(stored - was.height) < 1
    if (height > stored || reworded) queueSettleBlock(id, height)
  }

  // After each change of the words, or of what is stored for them. The latest rendering has been noted by the effect above.
  useLayoutEffect(() => {
    settle()
  })

  // And whenever the browser reports that the words changed size.
  useLayoutEffect(() => {
    const box = element.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      // A drag or a resize under way moves things as it goes; the height is settled when it ends and the stored size changes.
      if (useDiagram.getState().gesture !== null) return
      settle()
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  return element
}
