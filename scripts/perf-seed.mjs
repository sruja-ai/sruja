/*
 * The system the timed checks are run against (spec 19, N.2b): two diagrams holding 300 blocks
 * between them, one block of the first carrying a marker that opens the second. It is written into
 * the browser's storage under the key the app keeps its saved diagrams under (STORAGE_KEY,
 * src/io/storage.ts), in exactly the shape the app saves (`Saved`: version, open, prefs, diagrams;
 * each diagram with its id, name, model, viewport and savedAt), before the page loads — so the app
 * starts on it the way a returning visit does, with the second diagram already in this browser,
 * which is what a marker and a peek card need.
 *
 * It is a fixture of the perf run alone: it is never an example the app lists, and it is not
 * committed as a file of examples/. The models carry a layout entry for every block, as a save
 * does, so the move between levels is measured as it is on a real saved system: no auto-layout
 * between the click and the blocks on the canvas.
 */

/** The diagram on screen when the page opens, holding the marker. */
export const PARENT_ID = 'perf-parent'
/** The diagram beneath, opened by the marker. */
export const CHILD_ID = 'perf-child'
/** The marker's block in the parent, and the child's first block, whose appearance on the canvas
 * is what "the diagram beneath rendered" is read from. */
export const HUB_ID = 'perf-hub'
export const CHILD_FIRST_ID = 'c1'

export const PARENT_BLOCKS = 100
export const CHILD_BLOCKS = 200

/** The names the two diagrams are listed under. */
const PARENT_NAME = 'Timed-run system'
const CHILD_NAME = 'Timed-run detail'

/** A block starts 210 by 64, as the canvas sizes one; ten to a row, at the spacings the canvas leaves. */
const SIZE = { w: 210, h: 64 }
const COLUMNS = 10
const PITCH_X = 240
const PITCH_Y = 110
const CORE = { id: 'core', version: '1.0.0' }

/** A service block, as the app keeps one. */
function service(id, name) {
  return { id, type: 'service', name, props: {} }
}

/** `count` plainly named service blocks, p1 and c1 being the first of theirs. */
function plainServices(prefix, count) {
  return Array.from({ length: count }, (_, i) => service(`${prefix}${i + 1}`, `Block ${i + 1}`))
}

/**
 * A diagram of the given blocks on a grid, each with its place, joined by a connection to the block
 * before it along the row (a row's head has none), the way a saved diagram carries its drawing.
 */
function systemModel(level, ...nodes) {
  const layout = {}
  nodes.forEach((node, i) => {
    layout[node.id] = { x: 40 + (i % COLUMNS) * PITCH_X, y: 40 + Math.floor(i / COLUMNS) * PITCH_Y, ...SIZE }
  })
  const edges = []
  for (let i = 1; i < nodes.length; i++) {
    if (i % COLUMNS === 0) continue
    edges.push({ id: `e${i}`, from: nodes[i - 1].id, to: nodes[i].id, props: { call: 'sync', timeoutMs: null, retries: 0, circuitBreaker: false } })
  }
  return { version: 1, nodes, edges, layout, dismissed: [], packs: [CORE], level }
}

/**
 * The saved state the perf run starts from: the parent (100 blocks, the first of which opens the
 * child) is the diagram the page opens on; the child (200 blocks) is what the marker opens and the
 * peek card pictures. 300 blocks in all, as the done-when names.
 */
export function perfSaved() {
  const savedAt = Date.now()
  const parent = systemModel('containers', { ...service(HUB_ID, 'Into the detail'), opens: CHILD_ID }, ...plainServices('p', PARENT_BLOCKS - 1))
  const child = systemModel('components', ...plainServices('c', CHILD_BLOCKS))
  // Not the default view: one that is exactly the default is read as "never set" (viewToShow,
  // src/io/diagrams.ts), and the canvas would fit the whole system instead of keeping the view a
  // returning visit left behind — the blocks and the marker would come out a fraction of their size.
  const at = { x: -10, y: -10, zoom: 1 }
  return {
    version: 2,
    open: PARENT_ID,
    prefs: {},
    diagrams: [
      { id: PARENT_ID, name: PARENT_NAME, model: parent, viewport: at, savedAt },
      { id: CHILD_ID, name: CHILD_NAME, model: child, viewport: at, savedAt },
    ],
  }
}
