import { edge, model, node } from './fixtures.ts'
import type { Flow, Model, Step } from '../model/types.ts'

/*
 * The diagram the scenario export is held to: a gateway that asks an API for an order, the API
 * writing to a database behind a breaker and handing work to a queue, and the story of what
 * happens while the database is down. Every kind of step the player can show is in its flow, so
 * the export meets them all in one picture.
 */

/** The words of the step whose block is out of action: forty of them, the longest caption the band must hold. */
const FORTY_WORDS =
  'Orders DB takes no writes while it is down, so every order that arrives during the outage waits on the queue instead of being written, and the team watches the backlog grow until the database comes back and takes over.'

/** An id carrying the end of a style sheet and a script: what the export must meet only inside an escaped attribute. */
const SCRIPT_ID = 'x</style><script>window.pwned=1</script><style>'

/** A name too long for one line of a block or of a caption header, so the drawn block and the band must both give way. */
const LONG_NAME = 'Payment Gateway Service For Every Checkout In Every Region And Its Primary Replica Database And The Ledger It Writes To Every Morning'

/** The ordering diagram and its scenario, laid out so the three connections route the way they are drawn about. */
export function scenarioModel(): { model: Model; homeId: string; flow: Flow } {
  const built = model(
    [
      { ...node('gateway', 'service'), name: 'Gateway' },
      { ...node('orders', 'service'), name: 'Orders API' },
      { ...node('db', 'database'), name: 'Orders DB' },
      { ...node('queue', 'service'), name: 'Queue' },
    ],
    [
      edge('gateway', 'orders', {}, 'gateway->orders'),
      edge('orders', 'db', { circuitBreaker: true }, 'orders->db'),
      edge('orders', 'queue', {}, 'orders->queue'),
    ],
  )
  // Gateway on the left, Orders API in the middle, and Orders DB over Queue to its right, so no line crosses a block.
  built.layout = {
    gateway: { x: 0, y: 60, w: 200, h: 64 },
    orders: { x: 320, y: 60, w: 200, h: 64 },
    db: { x: 640, y: 0, w: 200, h: 64 },
    queue: { x: 640, y: 220, w: 200, h: 64 },
  }
  // The line the outage runs on is drawn curved and carries its words; the one to the queue is straight; the first keeps the smooth default.
  built.edges[1] = { ...built.edges[1]!, line: 'curved', label: 'writes' }
  built.edges[2] = { ...built.edges[2]!, line: 'straight' }
  const steps: Step[] = [
    { id: 's1', type: 'intro', caption: 'A customer orders, the database hangs, and the system keeps its word.' },
    { id: 's2', type: 'message', edge: 'gateway->orders', caption: 'The gateway asks Orders API to place the order.' },
    { id: 's3', type: 'response', edge: 'gateway->orders', caption: 'Orders API answers the gateway.' },
    { id: 's4', type: 'timeout', edge: 'orders->db', caption: 'The write to Orders DB times out.' },
    { id: 's5', type: 'retry', edge: 'orders->db', caption: 'Orders API tries the write once more.' },
    { id: 's6', type: 'fallback', edge: 'orders->db', caption: 'The breaker opens, and the call turns back at once.' },
    { id: 's7', type: 'note', failedNodes: ['db'], caption: FORTY_WORDS },
    {
      id: 's8',
      type: 'message',
      edge: 'orders->queue',
      caption: 'The order waits on the queue.',
      parallel: [{ id: 's8a', type: 'note', caption: 'The queue grows while the database is down.' }],
    },
    {
      id: 's9',
      type: 'message',
      diagram: 'other',
      caption: 'Another team walks their own runbook.',
      parallel: [{ id: 's9a', type: 'message', edge: 'orders->queue', caption: 'The queue keeps taking orders here.' }],
    },
    { id: 's10', type: 'note', diagram: 'other', caption: 'Their runbook says to wait the breaker out.' },
    { id: 's11', type: 'conclusion', caption: 'The breaker closes, and orders flow again.' },
  ]
  const flow: Flow = { id: 'place', name: 'Place an order', steps }
  return { model: { ...built, flows: [flow] }, homeId: 'home', flow }
}

/*
 * The same shape of diagram, named the way a reader names things: ampersands, angle brackets and
 * quotes in the ids, one id that closes a style sheet and opens a script, a name too long for the
 * block it was drawn in, and steps with nothing to say. What the export writes from it must open
 * everywhere and run nothing.
 */

/** The ordering diagram with hostile ids and names, and its short story about them. */
export function hostileScenarioModel(): { model: Model; homeId: string; flow: Flow } {
  const built = model(
    [
      { ...node('b&d', 'service', { replicas: 2, backups: true }), name: 'Alpha & Beta' },
      { ...node('c<d', 'service'), name: 'Gamma < Delta' },
      { ...node('q"t', 'database'), name: 'Quotes "here"' },
      { ...node(SCRIPT_ID, 'service'), name: LONG_NAME },
    ],
    [edge('b&d', 'c<d', {}, 'e&1'), edge('c<d', 'q"t', { circuitBreaker: true }, 'e<2'), edge('c<d', SCRIPT_ID, {}, 'e"3')],
  )
  // The long-named block was stored short, so it is drawn taller than its stored height says.
  built.layout = {
    'b&d': { x: 0, y: 60, w: 200, h: 64 },
    'c<d': { x: 320, y: 60, w: 200, h: 64 },
    'q"t': { x: 640, y: 0, w: 200, h: 64 },
    [SCRIPT_ID]: { x: 640, y: 220, w: 200, h: 40 },
  }
  // The line the outage runs on is drawn curved and carries its words, as in the ordering fixture.
  built.edges[1] = { ...built.edges[1]!, line: 'curved', label: 'writes' }
  const steps: Step[] = [
    { id: 'h1', type: 'intro', caption: 'Names that were not made for a style sheet.' },
    { id: 'h2', type: 'message', edge: 'e&1', caption: '' },
    { id: 'h3', type: 'timeout', edge: 'e<2', caption: '   ' },
    { id: 'h4', type: 'message', edge: 'e"3', caption: 'The long-named block is lit here.' },
  ]
  const flow: Flow = { id: 'hostile', name: 'Hostile names', steps }
  return { model: { ...built, flows: [flow] }, homeId: 'home', flow }
}
