/*
 * The system the Phase 4 walk starts from, in the shape a save is kept now (version 3), written
 * into the browser's storage before the page loads, so the app starts on it the way a returning
 * visit does. It is a fixture of the walk alone: never an example, never a file of examples/.
 *
 * Payments, four levels deep the way the walk's story goes:
 *   Payments overview
 *   ├─ Payment API, inside
 *   │  └─ Authorization, inside
 *   │     └─ Fraud detection, inside
 *   ├─ Ledger, inside
 *   └─ six plainly named blocks with nothing inside
 * and Chat beside it, whose root carries a chain of diagrams eight levels deep, for the folded
 * breadcrumb's keyboard walk.
 */

export const PAYMENTS_ID = 'sys-payments'
export const ROOT_ID = 'pay-root'
export const API_ID = 'pay-api'
export const AUTH_ID = 'pay-auth'
export const FRAUD_ID = 'pay-fraud'
export const LEDGER_ID = 'pay-ledger'
export const CHAT_ID = 'sys-chat'
export const CHAT_ROOT_ID = 'chat-root'
export const CHAT_LEVELS = 8

export const API_BLOCK = 'block-api'
export const AUTH_BLOCK = 'block-auth'
export const FRAUD_BLOCK = 'block-fraud'
export const LEDGER_BLOCK = 'block-ledger'

const SIZE = { w: 210, h: 64 }
const PITCH_Y = 110
const CORE = { id: 'core', version: '1.0.0' }
const DEFAULT_AT = { x: 0, y: 0, zoom: 1 }

const service = (id, name) => ({ id, type: 'service', name, props: {} })

/** A diagram record, its blocks in a column, the view as a save keeps it. */
function diagram(id, name, nodes, systemId, parent, viewport = DEFAULT_AT) {
  return {
    id,
    name,
    model: {
      version: 1,
      nodes,
      edges: [],
      layout: Object.fromEntries(nodes.map((node, i) => [node.id, { x: 40, y: 40 + i * PITCH_Y, ...SIZE }])),
      dismissed: [],
      packs: [CORE],
      level: parent === null ? 'containers' : 'components',
    },
    viewport,
    savedAt: Date.now(),
    systemId,
    parent,
  }
}

/** The save the Phase 4 walk starts from. */
export function phase4Saved() {
  const kept = new Date().toISOString()

  // The payments root: eight blocks — the API, the Ledger, and six with nothing inside.
  const rootNodes = [
    service(API_BLOCK, 'Payment API'),
    service(LEDGER_BLOCK, 'Ledger'),
    ...Array.from({ length: 6 }, (_, i) => service(`block-plain-${i + 1}`, `Plain ${i + 1}`)),
  ]
  const root = diagram(ROOT_ID, 'Payments overview', rootNodes, PAYMENTS_ID, null)

  const api = diagram(API_ID, 'Payment API, inside', [service(AUTH_BLOCK, 'Authorization')], PAYMENTS_ID, { diagramId: ROOT_ID, blockId: API_BLOCK })
  const auth = diagram(AUTH_ID, 'Authorization, inside', [service(FRAUD_BLOCK, 'Fraud detection')], PAYMENTS_ID, { diagramId: API_ID, blockId: AUTH_BLOCK })
  const fraud = diagram(FRAUD_ID, 'Fraud detection, inside', [service('fraud-db', 'Signals store')], PAYMENTS_ID, { diagramId: AUTH_ID, blockId: FRAUD_BLOCK })
  const ledger = diagram(LEDGER_ID, 'Ledger, inside', [service('ledger-db', 'The books')], PAYMENTS_ID, { diagramId: ROOT_ID, blockId: LEDGER_BLOCK })

  // Chat, and its chain eight levels deep: the root holds the first block, and each level holds the
  // block that leads to the next one.
  const chainNodes = (at) => [service(`chain-block-${at + 2}`, `Into level ${at + 3}`)]
  const chatRoot = diagram(CHAT_ROOT_ID, 'Chat overview', [service('chain-block-1', 'Into level 2')], CHAT_ID, null)
  const chain = Array.from({ length: CHAT_LEVELS - 1 }, (_, at) =>
    diagram(`chat-level-${at + 2}`, `Level ${at + 2}, inside`, chainNodes(at), CHAT_ID, {
      diagramId: at === 0 ? CHAT_ROOT_ID : `chat-level-${at + 1}`,
      blockId: `chain-block-${at + 1}`,
    }),
  )

  return {
    version: 3,
    open: ROOT_ID,
    prefs: { paletteOpen: true, panelOpen: false },
    diagrams: [root, api, auth, fraud, ledger, chatRoot, ...chain],
    systems: {
      [PAYMENTS_ID]: { id: PAYMENTS_ID, name: 'Payments', rootDiagramId: ROOT_ID, createdAt: kept, updatedAt: kept, lastOpenedDiagramId: ROOT_ID },
      [CHAT_ID]: { id: CHAT_ID, name: 'Chat', rootDiagramId: CHAT_ROOT_ID, createdAt: kept, updatedAt: kept, lastOpenedDiagramId: CHAT_ROOT_ID },
    },
    lastOpenedSystemId: PAYMENTS_ID,
  }
}
