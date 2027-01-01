import { create } from 'zustand'
import type { Frame } from '../model/playback.ts'
import type { Model } from '../model/types.ts'

/*
 * The focused view of a talk: while a step plays, the canvas keeps what that step asks for — the
 * blocks it lights or shows out of action, the groups that hold them, and the connections between
 * them — and takes the rest of the architecture off the canvas until the talk or the presenter
 * asks for it back. Nothing here is saved; it is all screen state of the talk.
 */

/**
 * The part of the diagram one frame of a talk keeps on the canvas, or nothing when the frame asks
 * for the whole of it: a frame that shows the diagram whole, and a step that lights nothing here,
 * take nothing off the canvas, so the view is never left blank.
 */
export function focusedViewOf(model: Pick<Model, 'nodes' | 'edges'>, frame: Frame): { blocks: ReadonlySet<string>; links: ReadonlySet<string> } | null {
  if (frame.whole) return null
  const kept = new Set([...frame.lit, ...frame.down])
  if (kept.size === 0) return null
  // A group stands while something it holds is asked for, so no block is drawn without its frames.
  const parentOf = new Map(model.nodes.filter((node) => node.parent !== undefined).map((node) => [node.id, node.parent!]))
  for (const id of kept) {
    for (let above = parentOf.get(id); above !== undefined && !kept.has(above); above = parentOf.get(above)) kept.add(above)
  }
  // A connection is drawn only while both of its ends are: a dot has nowhere to travel along one
  // that reaches off the canvas, and the rest of the architecture stays out of the picture.
  const links = new Set(model.edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to)).map((edge) => edge.id))
  return { blocks: kept, links }
}

type PresentFocusState = {
  /** Whether the presenter asked for the whole architecture instead of the steps' own part of it. */
  full: boolean
  showFull: (full: boolean) => void
}

/** The presenter's toggle of the whole architecture, in its own tiny store (decisionPopoverState.ts is the example). */
export const usePresentFocus = create<PresentFocusState>()((set) => ({
  full: false,
  showFull: (full) => set({ full }),
}))
