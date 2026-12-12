/*
 * What the sheet for sharing a diagram shows, worked out from what is known. Like the rows of the More sheet
 * (more.ts), it is plain data: the sheet only has to draw it, and the part that asks the service keeps it up to date.
 */

export type ShareSheet = {
  /**
   * What the service asks for before it keeps a share: the key of a check that a person is asking, `none` where it asks
   * for nothing, `asking` until it has said, and `no-answer` where it said nothing.
   */
  check: 'asking' | 'none' | 'no-answer' | string
  /** The link this browser made for the diagram, if it made one. */
  link: { url: string; until: string; /** Whether the diagram has changed since the link was made or last sent. */ changed: boolean } | null
  /** Whether the diagram is more than a link may hold. */
  tooLarge: boolean
  /** What is being asked of the service now. */
  doing: 'nothing' | 'sending' | 'ending'
  /** Whether a link can be asked for now: a proof of a person is had, where one is asked for. */
  ready: boolean
  /** Why the last ask came to nothing, in words, if it did. */
  trouble: string | null
  copying: 'idle' | 'copied' | 'refused'
  /** Whether the sheet is asking whether its link should be stopped. */
  stopping: boolean
}

/** What the sheet can be asked to do. */
export type ShareActions = {
  make: () => void
  copy: () => void
  askToStop: () => void
  keep: () => void
  stop: () => void
  download: () => void
  close: () => void
}

/** The sheet as it is before anything is known. */
export const NOTHING_ASKED: ShareSheet = { check: 'asking', link: null, tooLarge: false, doing: 'nothing', ready: false, trouble: null, copying: 'idle', stopping: false }

/** When a link stops working, in words: when it will, or that it has. */
export function worksUntil(until: string, now: number = Date.now()): string {
  const at = Date.parse(until)
  if (Number.isNaN(at)) return ''
  const day = new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  return at < now ? `This link stopped working on ${day}.` : `This link works until ${day}.`
}
