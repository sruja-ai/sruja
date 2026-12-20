/** A drawing that defines its own block type as a kind of service, with a retry budget longer than its caller waits. */
export const CUSTOM = {
  version: 1,
  blocks: [{ type: 'queueWorker', label: 'Queue worker', colour: '#123456', category: 'Compute', extends: 'service' }],
  nodes: [
    { id: 'caller', type: 'service', name: 'Caller', props: { instances: 2 } },
    { id: 'worker', type: 'queueWorker', name: 'Queue worker', props: { instances: 2 } },
    { id: 'db', type: 'database', name: 'DB', props: { replicas: 2, backups: true } },
  ],
  edges: [
    { id: 'e1', from: 'caller', to: 'worker', props: { call: 'sync', timeoutMs: 1000 } },
    { id: 'e2', from: 'worker', to: 'db', props: { call: 'sync', timeoutMs: 1000, retries: 3 } },
  ],
}
