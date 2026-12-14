import { addBlock, resizeBlock, updateBlock } from '../model/ops.ts'
import type { Point } from '../model/ops.ts'
import { sizeFor } from '../model/blockText.ts'
import { blockSummary } from '../model/summary.ts'
import type { Flow, Props } from '../model/types.ts'
import { idPrefix, nextId } from '../model/defaults.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'

/** What a diagram is called when it starts from the example. */
export const EXAMPLE_NAME = 'Orders system example'

/**
 * A small order-processing system that shows what the review is for: a few questions worth
 * answering, and some places where the design already has an answer.
 */
export function exampleModel(packs: readonly PackManifest[]): Model {
  let model = emptyModel()
  let ordersApi: string
  let orderEvents: string
  let notifications: string
  let ordersDb: string
  let ordersCache: string
  let email: string

  ;[model] = place(model, 'loadBalancer', 'Load balancer', {}, { x: 40, y: 180 }, packs)
  ;[model, ordersApi] = place(model, 'service', 'Orders API', { instances: 1 }, { x: 320, y: 180 }, packs)
  // Backups are taken, so only the single copy is asked about: a design settles one thing at a time.
  ;[model, ordersDb] = place(model, 'database', 'Orders DB', { replicas: 1, backups: true }, { x: 600, y: 20 }, packs)
  // The cache is a place where the design already has an answer: entries expire, and it runs in more than one copy.
  ;[model, ordersCache] = place(model, 'cache', 'Orders cache', { instances: 3, ttlSeconds: 300 }, { x: 600, y: 340 }, packs)
  ;[model, orderEvents] = place(model, 'queue', 'Order events', { consumers: 2 }, { x: 320, y: 440 }, packs)
  ;[model, notifications] = place(model, 'service', 'Notification service', { instances: 2 }, { x: 600, y: 440 }, packs)
  ;[model, email] = place(model, 'externalSystem', 'Email provider', {}, { x: 880, y: 440 }, packs)

  const link = (from: string, to: string, props: Props = {}) => {
    const id = nextId(model, 'e')
    model = { ...model, edges: [...model.edges, { id, from, to, props: { call: 'sync', timeoutMs: null, retries: 0, circuitBreaker: false, ...props } }] }
  }

  link('lb1', ordersApi)
  link(ordersApi, ordersDb, { call: 'sync', interaction: 'read-write' })
  link(ordersApi, ordersCache, { timeoutMs: 200, interaction: 'reads' })
  link(ordersApi, orderEvents, { call: 'async', interaction: 'sends' })
  link(orderEvents, notifications, { call: 'async', interaction: 'takes' })
  // The call to the email provider has no timeout on purpose, which is asked about firmly; the save to the database has none chosen yet, which is asked about gently.
  link(notifications, email, { timeoutMs: 0, retries: 3, protocol: 'http' })

  // Two scenarios to play: the usual path of an order, and what happens instead when the database is down.
  const flows: Flow[] = [
    {
      id: 'order',
      name: 'Place an order',
      steps: [
        { id: 'o1', type: 'intro', caption: 'A customer places an order.', nodes: ['lb1'] },
        { id: 'o2', type: 'message', caption: 'The load balancer hands the request to the Orders API.', edge: 'e1' },
        { id: 'o3', type: 'message', caption: 'The API checks the cache for the product.', edge: 'e3' },
        { id: 'o4', type: 'message', caption: 'It saves the order in the database.', edge: 'e2' },
        { id: 'o5', type: 'message', caption: 'It puts an event on the queue to say the order was placed.', edge: 'e4' },
        { id: 'o6', type: 'message', caption: 'The notification service picks up the event.', edge: 'e5' },
        { id: 'o7', type: 'message', caption: 'It asks the email provider to send the confirmation.', edge: 'e6' },
        { id: 'o8', type: 'conclusion', caption: 'The order is saved, and the customer is told.' },
      ],
    },
    {
      id: 'order-db-down',
      name: 'The database is down',
      base: 'order',
      branchAfter: 'o3',
      steps: [
        { id: 'o9', type: 'timeout', caption: 'The save to the database times out.', edge: 'e2', failedNodes: ['db1'] },
        { id: 'o10', type: 'fallback', caption: 'The API answers from what it has, and the order waits to be saved again.', edge: 'e3' },
      ],
    },
  ]

  // The packs that are on stay on, core first: an example is a diagram to start from, not a change of subject.
  return { ...model, packs: packs.map(({ id, version }) => ({ id, version })), flows }
}

/**
 * Adds a block and gives it a name and properties. It is sized for the name and properties it ends
 * up with, not for the ones a new block of its type starts with. Returns the model and the block's id.
 */
export function place(model: Model, type: string, name: string, props: Props, at: Point, packs: readonly PackManifest[]): [Model, string] {
  const id = nextId(model, idPrefix(packs, type))
  const named = updateBlock(addBlock(model, type, at, packs), id, { name, props })
  return [resizeBlock(named, id, sizeFor(name, blockSummary(packs, type, props))), id]
}
