import type { Starter, Suggestion } from '../types.ts'

/*
 * What the pack offers beyond its blocks: what tends to come after what, and a piece to drop in
 * whole — a request coming in through the load balancer to the compute, the database behind it, a
 * cache beside it, and a queue to one side.
 */

/** What usually comes next, with the likeliest first among those that share a weight. */
export const suggestions: readonly Suggestion[] = [
  // What a request meets on its way in, and what stands behind the compute.
  { from: 'client', to: 'cloudfront', weight: 3, reason: 'CloudFront keeps the pages and files close to whoever asks for them.' },
  { from: 'service', to: 'rds', weight: 3, reason: 'RDS keeps the data the service is responsible for.' },
  { from: 'job', to: 'sqs', weight: 3, reason: 'SQS holds the work until the job takes it.' },
  // Between the pack's own blocks.
  { from: 'sqs', to: 'lambda', weight: 3, reason: 'Lambda runs on each message the queue holds.' },
  { from: 'fargate', to: 'rds', weight: 3, reason: 'Fargate keeps the data the service is responsible for.' },
]

const W = 200
const H = 64

/** A request through the front door, with what stands behind it, laid out to be read left to right. */
export const starters: readonly Starter[] = [
  {
    id: 'request-on-aws',
    name: 'A request on AWS',
    description: 'A load balancer in front of a server, a database behind it, a cache beside it and a queue to one side.',
    diagram: {
      nodes: [
        { id: 'st-elb', type: 'elb', name: 'Elastic Load Balancing', props: {} },
        { id: 'st-ec2', type: 'ec2', name: 'Orders API', props: {} },
        { id: 'st-rds', type: 'rds', name: 'Orders DB', props: {} },
        { id: 'st-cache', type: 'elasticache', name: 'Session cache', props: {} },
        { id: 'st-queue', type: 'sqs', name: 'Order events', props: {} },
        { id: 'st-lambda', type: 'lambda', name: 'Send email', props: {} },
      ],
      edges: [
        { id: 'st-e1', from: 'st-elb', to: 'st-ec2', props: {} },
        { id: 'st-e2', from: 'st-ec2', to: 'st-rds', props: { interaction: 'read-write' } },
        { id: 'st-e3', from: 'st-ec2', to: 'st-cache', props: { interaction: 'reads' } },
        { id: 'st-e4', from: 'st-ec2', to: 'st-queue', props: { interaction: 'sends' } },
        { id: 'st-e5', from: 'st-queue', to: 'st-lambda', props: { interaction: 'takes' } },
      ],
      layout: {
        'st-elb': { x: 0, y: 128, w: W, h: H },
        'st-ec2': { x: 280, y: 128, w: W, h: H },
        'st-rds': { x: 560, y: 0, w: W, h: H },
        'st-cache': { x: 560, y: 128, w: W, h: H },
        'st-queue': { x: 560, y: 256, w: W, h: H },
        'st-lambda': { x: 840, y: 256, w: W, h: H },
      },
    },
  },
]
