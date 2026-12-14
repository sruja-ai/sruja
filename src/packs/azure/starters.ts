import type { Starter, Suggestion } from '../types.ts'

/*
 * What the pack offers beyond its blocks: what tends to come after what, and a piece to drop in
 * whole — a request coming in through the load balancer to the compute, the database behind it, a
 * cache beside it, and a queue to one side.
 */

/** What usually comes next, with the likeliest first among those that share a weight. */
export const suggestions: readonly Suggestion[] = [
  // What a request meets on its way in, and what stands behind the compute.
  { from: 'client', to: 'frontDoor', weight: 3, reason: 'Front Door keeps the pages and files close to whoever asks for them.' },
  { from: 'service', to: 'sqlDb', weight: 3, reason: 'SQL Database keeps the data the service is responsible for.' },
  { from: 'job', to: 'serviceBus', weight: 3, reason: 'Service Bus holds the work until the job takes it.' },
  // Between the pack's own blocks.
  { from: 'serviceBus', to: 'functions', weight: 3, reason: 'Functions runs on each message the queue holds.' },
  { from: 'containerApps', to: 'sqlDb', weight: 3, reason: 'Container Apps keeps the data the service is responsible for.' },
]

const W = 200
const H = 64

/** A request through the front door, with what stands behind it, laid out to be read left to right. */
export const starters: readonly Starter[] = [
  {
    id: 'request-on-azure',
    name: 'A request on Azure',
    description: 'A load balancer in front of the compute, a database behind it, a cache beside it and a queue to one side.',
    diagram: {
      nodes: [
        { id: 'st-lb', type: 'lb', name: 'Azure Load Balancer', props: {} },
        { id: 'st-apps', type: 'containerApps', name: 'Orders API', props: {} },
        { id: 'st-db', type: 'sqlDb', name: 'Orders DB', props: {} },
        { id: 'st-cache', type: 'redis', name: 'Session cache', props: {} },
        { id: 'st-queue', type: 'serviceBus', name: 'Order events', props: {} },
        { id: 'st-fn', type: 'functions', name: 'Send email', props: {} },
      ],
      edges: [
        { id: 'st-e1', from: 'st-lb', to: 'st-apps', props: {} },
        { id: 'st-e2', from: 'st-apps', to: 'st-db', props: { interaction: 'read-write' } },
        { id: 'st-e3', from: 'st-apps', to: 'st-cache', props: { interaction: 'reads' } },
        { id: 'st-e4', from: 'st-apps', to: 'st-queue', props: { interaction: 'sends' } },
        { id: 'st-e5', from: 'st-queue', to: 'st-fn', props: { interaction: 'takes' } },
      ],
      layout: {
        'st-lb': { x: 0, y: 128, w: W, h: H },
        'st-apps': { x: 280, y: 128, w: W, h: H },
        'st-db': { x: 560, y: 0, w: W, h: H },
        'st-cache': { x: 560, y: 128, w: W, h: H },
        'st-queue': { x: 560, y: 256, w: W, h: H },
        'st-fn': { x: 840, y: 256, w: W, h: H },
      },
    },
  },
]
