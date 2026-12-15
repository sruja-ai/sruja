/*
 * The move between diagrams (spec 19, N.2b): going down zooms into the block and the diagram
 * beneath grows out of where it was; going up does the reverse. Under `prefers-reduced-motion` it
 * is a cross-fade of under 150 ms. A move is never slower than 300 ms in all, and input is not
 * blocked while it plays: a second move cuts the first short.
 */

/** The least of a document, so this can be given a stand-in. */
type Canvas = {
  classList: {
    add: (...names: string[]) => void
    remove: (...names: string[]) => void
  }
}
type Doc = {
  querySelector: (selectors: string) => Canvas | null
  documentElement: { style: { setProperty: (name: string, value: string) => void } }
}

const DURATION = 200
const FADE = 140
const WAIT = 300

let playing: ReturnType<typeof setTimeout> | null = null

/** Whether the person asked for less movement. */
export function reducedMotion(doc: Pick<Document, 'querySelector'> | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  if (!doc || typeof doc.querySelector !== 'function') return true
  const asked = doc.querySelector('[data-reduced-motion]')
  if (asked) return true
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Plays the move into (or out of) a diagram. `how` is `down` when going into a block's diagram and
 * `up` when coming back. The canvas is given a class the stylesheet turns into the move; a second
 * move cuts the first short.
 */
export function playMove(how: 'down' | 'up', doc: Doc | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc || typeof doc.querySelector !== 'function') return
  const canvas = doc.querySelector('.app__canvas')
  if (!canvas) return
  const quiet = reducedMotion(doc)
  const inClass = quiet ? 'nav-fade-in' : how === 'down' ? 'nav-zoom-in' : 'nav-zoom-out'
  const outClass = quiet ? 'nav-fade-out' : how === 'down' ? 'nav-zoom-out' : 'nav-zoom-in'
  if (playing) {
    clearTimeout(playing)
    canvas.classList.remove('nav-fade-in', 'nav-fade-out', 'nav-zoom-in', 'nav-zoom-out')
  }
  canvas.classList.add(outClass)
  playing = setTimeout(() => {
    canvas.classList.remove(outClass)
    canvas.classList.add(inClass)
    playing = setTimeout(() => {
      canvas.classList.remove(inClass)
      playing = null
    }, quiet ? FADE : DURATION)
  }, quiet ? FADE : 80)
  doc.documentElement.style.setProperty('--nav-move-ms', `${quiet ? FADE : DURATION}ms`)
}

/** Forgets a move that is still playing, as when the app is closed. */
export function stopMove(): void {
  if (playing) clearTimeout(playing)
  playing = null
}

/** Whether a move is in play, so a second one can cut it short. */
export function moving(): boolean {
  return playing !== null
}

/** The longest a move may take in all. */
export const MOVE_LIMIT = WAIT
