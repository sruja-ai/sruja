import type { Model, ModelEdge, ModelNode } from '../../model/types.ts'
import { core } from '../core/manifest.ts'
import type { Example } from '../types.ts'

/*
 * The sample: a small order system on Azure, drawn as the pack would draw it — a request through
 * the load balancer, the compute behind it, the database and cache behind that, and a queue to one
 * side with a job on it. A few things are left undecided on purpose, so that its review has
 * questions to show: nothing on the canvas is hidden by anything else, and the lines are read at
 * a glance.
 */

const W = 200
const H = 64

const nodes: ModelNode[] = [
  { id: 'user1', type: 'user', name: 'Customer', props: {} },
  { id: 'lb1', type: 'lb', name: 'Azure Load Balancer', props: {} },
  { id: 'api1', type: 'containerApps', name: 'Orders API', props: {} },
  { id: 'db1', type: 'cosmos', name: 'Orders DB', props: {} },
  { id: 'cache1', type: 'redis', name: 'Session cache', props: {} },
  { id: 'queue1', type: 'serviceBus', name: 'Order events', props: {} },
  { id: 'mail1', type: 'functions', name: 'Send email', props: {} },
  { id: 'entra1', type: 'entra', name: 'Microsoft Entra ID', props: {} },
  { id: 'post1', type: 'externalSystem', name: 'Email provider', props: { owned: false } },
]

const edges: ModelEdge[] = [
  { id: 'e1', from: 'user1', to: 'lb1', props: { interaction: 'uses' } },
  { id: 'e2', from: 'lb1', to: 'api1', props: { interaction: 'call', timeoutMs: 3000 } },
  { id: 'e3', from: 'api1', to: 'db1', props: { interaction: 'read-write', timeoutMs: 1000 } },
  { id: 'e4', from: 'api1', to: 'cache1', props: { interaction: 'reads', timeoutMs: 500 } },
  { id: 'e5', from: 'api1', to: 'queue1', props: { interaction: 'sends' } },
  { id: 'e6', from: 'queue1', to: 'mail1', props: { interaction: 'takes' } },
  { id: 'e7', from: 'mail1', to: 'post1', props: { interaction: 'sends' } },
  { id: 'e8', from: 'api1', to: 'entra1', props: { interaction: 'uses' } },
]

const layout: Model['layout'] = {
  user1: { x: 0, y: 232, w: W, h: H },
  lb1: { x: 260, y: 232, w: W, h: H },
  api1: { x: 520, y: 232, w: W, h: H },
  entra1: { x: 520, y: 96, w: W, h: H },
  db1: { x: 780, y: 40, w: W, h: H },
  cache1: { x: 780, y: 232, w: W, h: H },
  queue1: { x: 780, y: 424, w: W, h: H },
  mail1: { x: 1040, y: 424, w: W, h: H },
  post1: { x: 1300, y: 424, w: W, h: H },
}

const flows: Model['flows'] = [
  {
    id: 'flow1',
    name: 'Place an order',
    steps: [
      { id: 's1', type: 'intro', caption: 'A customer places an order.' },
      { id: 's2', type: 'message', caption: 'The load balancer hands the request to the Orders API.', edge: 'e2' },
      { id: 's3', type: 'message', caption: 'The API checks the cache for the product.', edge: 'e4' },
      { id: 's4', type: 'message', caption: 'It saves the order in the database.', edge: 'e3' },
      { id: 's5', type: 'message', caption: 'It puts an event on the queue to say the order was placed.', edge: 'e5' },
      { id: 's6', type: 'message', caption: 'The job on the queue asks the email provider to send the confirmation.', edge: 'e7' },
      { id: 's7', type: 'conclusion', caption: 'The order is saved, and the customer is told.' },
    ],
  },
]

export const azureExample: Example = {
  id: 'azure-orders',
  name: 'Orders on Azure',
  description: 'Azure Load Balancer in front of Container Apps, Cosmos DB behind it, Azure Cache for Redis beside it, and a Service Bus queue to one side.',
  // The example is a file like any other: it lists the packs it was drawn with, core first.
  model: {
    version: 1,
    nodes,
    edges,
    layout,
    dismissed: [],
    packs: [{ id: core.id, version: core.version }, { id: 'azure', version: '0.1.0' }],
    flows,
  },
}
