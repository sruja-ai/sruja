import type { HostedDraft } from '../io/hostedDraft.ts'

export const example: HostedDraft = {
  title: 'Order receipts',
  proposal: 'Queue receipts so a slow email provider cannot delay checkout.',
  questions: ['How long should we retain undelivered receipts?'],
  checks: [{
    blockType: 'job', incoming: 'takes', question: 'Could a retry send a duplicate receipt?',
    why: 'The worker could stop after sending email but before acknowledging the message.',
    suggestion: 'Replay the same order event twice and check how many emails arrive.',
  }],
  blocks: [
    { id: 'orders', type: 'service', name: 'Orders' },
    { id: 'events', type: 'queue', name: 'Order events' },
    { id: 'worker', type: 'job', name: 'Email worker' },
  ],
  connections: [
    { from: 'orders', to: 'events', interaction: 'sends', label: 'Order placed' },
    { from: 'events', to: 'worker', interaction: 'takes', label: 'Send receipt' },
  ],
}
