import type { Model, ModelEdge, ModelNode } from '../model/types.ts'

/** Each level's answer, as plain object edits: the change its lesson is about. */
export const solutions: Record<string, (model: Model) => Model> = {
  'one-of-everything': (start) => ({
    ...start,
    nodes: start.nodes.map((node) =>
      node.type === 'loadBalancer' || node.type === 'service' ? { ...node, props: { ...node.props, instances: 2 } } : node,
    ),
    edges: start.edges.map((edge) => (toIs(start, edge, 'database') ? { ...edge, props: { ...edge.props, timeoutMs: 500 } } : edge)),
  }),
  'ten-times-the-reads': (start) => ({
    ...start,
    nodes: start.nodes.map((node) => (node.type === 'cache' ? { ...node, props: { ...node.props, instances: 2, ttlSeconds: 300 } } : node)),
    edges: start.edges.map((edge) => (toIs(start, edge, 'database') ? { ...edge, props: { ...edge.props, interaction: 'writes' } } : edge)),
  }),
  'charged-twice': (start) => ({
    ...start,
    edges: start.edges.map((edge) =>
      toIs(start, edge, 'externalSystem') ? { ...edge, props: { ...edge.props, timeoutMs: 2000, idempotent: true, circuitBreaker: true } } : edge,
    ),
  }),
  'the-queue-that-stops': (start) => ({
    ...start,
    nodes: start.nodes.map((node) => (node.type === 'queue' ? { ...node, props: { ...node.props, consumers: 2, deadLetter: true } } : node)),
  }),
  'a-bad-night': (start) => ({
    ...start,
    nodes: start.nodes.map((node) => (node.type === 'database' ? { ...node, props: { ...node.props, replicas: 2, backups: true } } : node)),
  }),
}

function toIs(model: Model, edge: ModelEdge, type: string): boolean {
  return model.nodes.some((node: ModelNode) => node.id === edge.to && node.type === type)
}
