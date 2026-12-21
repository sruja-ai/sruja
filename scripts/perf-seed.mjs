/*
 * The system the timed checks are run against (spec 19, N.2b): two diagrams holding 300 blocks
 * between them, one block of the first carrying a marker that opens the second. It is written into
 * the browser's storage under the key the app keeps its saved diagrams under (STORAGE_KEY,
 * src/io/storage.ts), in exactly the shape the app saves now (version 3: open, prefs, systems, and
 * the diagrams; each diagram with its id, name, model, viewport, savedAt, systemId and parent),
 * before the page loads — so the app starts on it the way a returning visit does, with no migration
 * report standing over the canvas, and the second diagram already in this browser, which is what a
 * marker and a peek card need.
 *
 * It is a fixture of the perf run alone: it is never an example the app lists, and it is not
 * committed as a file of examples/. The models carry a layout entry for every block, as a save
 * does, so the move between levels is measured as it is on a real saved system: no auto-layout
 * between the click and the blocks on the canvas.
 *
 * Beside it stands `mapSaved`, the save the walk of the map (the systems change) starts from, in
 * the shape a save is kept now (version 3): two systems, one of them a root with thirty blocks in
 * a column, each block holding a diagram of its own, the other two diagrams wide. It is a fixture
 * of the walk alone, on the same terms: never an example, never a file of examples/.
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
 * The saved state the perf run starts from: one system, holding the parent (100 blocks, the first
 * of which opens the child) as its root — the diagram the page opens on — and the child (200
 * blocks) as the inside of that block, which the marker opens and the peek card pictures. 300
 * blocks in all, as the done-when names.
 */
export function perfSaved() {
  const savedAt = Date.now()
  const kept = new Date(savedAt).toISOString()
  const parent = systemModel('containers', { ...service(HUB_ID, 'Into the detail'), opens: CHILD_ID }, ...plainServices('p', PARENT_BLOCKS - 1))
  const child = systemModel('components', ...plainServices('c', CHILD_BLOCKS))
  // Not the default view: one that is exactly the default is read as "never set" (viewToShow,
  // src/io/diagrams.ts), and the canvas would fit the whole system instead of keeping the view a
  // returning visit left behind — the blocks and the marker would come out a fraction of their size.
  const at = { x: -10, y: -10, zoom: 1 }
  return {
    version: 3,
    open: PARENT_ID,
    prefs: {},
    diagrams: [
      { id: PARENT_ID, name: PARENT_NAME, model: parent, viewport: at, savedAt, systemId: PARENT_ID, parent: null },
      { id: CHILD_ID, name: CHILD_NAME, model: child, viewport: at, savedAt, systemId: PARENT_ID, parent: { diagramId: PARENT_ID, blockId: HUB_ID } },
    ],
    systems: {
      [PARENT_ID]: { id: PARENT_ID, name: PARENT_NAME, rootDiagramId: PARENT_ID, createdAt: kept, updatedAt: kept },
    },
    lastOpenedSystemId: PARENT_ID,
  }
}

/*
 * The save the walk of the map starts from (the systems change): the system "Payments platform",
 * whose root holds thirty blocks in a column, each block the outside of a diagram of its own named
 * "<block name>, inside" — one of the blocks is the Ledger, so one of the diagrams is "Ledger,
 * inside" — and, beside it, the system "Chat", two diagrams wide. Thirty-one diagrams in the one
 * system and two in the other, as the walk's counts speak of.
 */

/** The system the map is walked in, and the diagram at its top. */
export const MAP_SYSTEM_ID = 'sys-payments'
export const MAP_ROOT_ID = 'pay-root'

/** How many blocks the root holds, and so how many diagrams beneath it. */
export const MAP_CHILDREN = 30

/** The Ledger's block, near the middle of the column, and the diagram that is the inside of it. At
 * the scroll the walk takes, its row stands in view, and the filter's word picks it. */
export const LEDGER_BLOCK_INDEX = 10
export const LEDGER_CHILD_ID = 'pay-child-11'
export const LEDGER_CHILD_NAME = 'Ledger, inside'

/** The other system, and its two diagrams: the top, and the inside of the block "Rooms". */
export const CHAT_SYSTEM_ID = 'sys-chat'
export const CHAT_ROOT_ID = 'chat-root'
export const CHAT_ROOT_NAME = 'Chat'
export const CHAT_CHILD_NAME = 'Rooms, inside'

/** Where the blocks of the root stand: one column, a block's height apart. */
const MAP_PITCH_Y = 110

/** The view a diagram was never moved from, read as "never set" — so the canvas fits the diagram. */
const DEFAULT_AT = { x: 0, y: 0, zoom: 1 }

/**
 * The root's thirty blocks, in the order they stand in the column. The Ledger takes its place near
 * the middle, so its row is on screen at the scroll the walk reads.
 */
function mapBlocks() {
  return Array.from({ length: MAP_CHILDREN }, (_, i) => {
    const name = i === LEDGER_BLOCK_INDEX ? 'Ledger' : `Block ${i + 1}`
    return service(`b${i + 1}`, name)
  })
}

/**
 * A small diagram for the inside of a block: two plainly named blocks. Nothing in them says
 * "ledger", so the filter's word picks the Ledger's diagram alone of the thirty.
 */
function insideModel() {
  return { version: 1, nodes: [service('in-a', 'Part one'), service('in-b', 'Part two')], edges: [], layout: { 'in-a': { x: 40, y: 40, ...SIZE }, 'in-b': { x: 40, y: 150, ...SIZE } }, dismissed: [], packs: [CORE], level: 'components' }
}

/**
 * The saved state the walk of the map starts from, in the shape a save is kept now (version 3):
 * the systems named with their roots, every diagram with the system it belongs to and the block it
 * is the inside of, the payments system the one the page opens on, and the view as it was left.
 */
export function mapSaved() {
  const savedAt = Date.now()
  const kept = new Date().toISOString()
  const blocks = mapBlocks()
  const rootModel = {
    version: 1,
    nodes: blocks.map((block, i) => ({ ...block, opens: `pay-child-${i + 1}` })),
    edges: [],
    layout: Object.fromEntries(blocks.map((block, i) => [block.id, { x: 40, y: 40 + i * MAP_PITCH_Y, ...SIZE }])),
    dismissed: [],
    packs: [CORE],
    level: 'containers',
  }
  const root = { id: MAP_ROOT_ID, name: 'Payments platform', model: rootModel, viewport: DEFAULT_AT, savedAt, systemId: MAP_SYSTEM_ID, parent: null }
  const children = blocks.map((block, i) => ({
    id: `pay-child-${i + 1}`,
    name: `${block.name}, inside`,
    model: insideModel(),
    viewport: DEFAULT_AT,
    savedAt,
    systemId: MAP_SYSTEM_ID,
    parent: { diagramId: MAP_ROOT_ID, blockId: block.id },
  }))
  const chatModel = { version: 1, nodes: [service('chat-room', 'Rooms')], edges: [], layout: { 'chat-room': { x: 40, y: 40, ...SIZE } }, dismissed: [], packs: [CORE], level: 'containers' }
  const chatRoot = { id: CHAT_ROOT_ID, name: CHAT_ROOT_NAME, model: chatModel, viewport: DEFAULT_AT, savedAt, systemId: CHAT_SYSTEM_ID, parent: null }
  const chatChild = { id: 'chat-inside', name: CHAT_CHILD_NAME, model: insideModel(), viewport: DEFAULT_AT, savedAt, systemId: CHAT_SYSTEM_ID, parent: { diagramId: CHAT_ROOT_ID, blockId: 'chat-room' } }
  return {
    version: 3,
    open: MAP_ROOT_ID,
    // The panels as a returning visitor left them: the map open beside the canvas, the review put away.
    prefs: { paletteOpen: true, panelOpen: false },
    diagrams: [root, ...children, chatRoot, chatChild],
    systems: {
      [MAP_SYSTEM_ID]: { id: MAP_SYSTEM_ID, name: 'Payments platform', rootDiagramId: MAP_ROOT_ID, createdAt: kept, updatedAt: kept, lastOpenedDiagramId: MAP_ROOT_ID },
      [CHAT_SYSTEM_ID]: { id: CHAT_SYSTEM_ID, name: CHAT_ROOT_NAME, rootDiagramId: CHAT_ROOT_ID, createdAt: kept, updatedAt: kept },
    },
    lastOpenedSystemId: MAP_SYSTEM_ID,
  }
}

/** The save the review-names walk starts from: the map's root diagram alone, carrying two blocks
    whose names differ only in the suffix at their far end, cut off at three lines. Built of the
    map seed and the perf seed, so the review's single-instance findings have real names to
    overflow. A fixture of the walk alone, on the same terms: never an example, never a file of
    examples/. */
export function similarNames() {
  const saved = mapSaved()
  const [diagram] = saved.diagrams
  saved.diagrams = [diagram]
  saved.systems = { [diagram.systemId]: saved.systems[diagram.systemId] }
  saved.prefs = { paletteOpen: false, panelOpen: false }
  const model = perfSaved().diagrams[0].model
  model.nodes = model.nodes.slice(1, 3)
  model.edges = [model.edges[1]]
  for (const [index, node] of model.nodes.entries()) {
    node.name = 'Order fulfilment '.repeat(12) + (index ? 'EAST' : 'WEST')
    node.props.instances = 1
  }
  diagram.model = model
  return saved
}
