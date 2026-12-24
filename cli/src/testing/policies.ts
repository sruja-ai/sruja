/*
 * Two internal policies over one block type that the drawing defines. Each check says where its control comes from
 * and who owns it, so the same question asked by two policies can be told apart on every surface.
 */

const LEDGER = { type: 'ledger', label: 'Ledger', colour: '#123456', category: 'Data', extends: 'database' }

const check = (rule: Record<string, unknown>, control?: Record<string, unknown>) => ({ ...rule, ...(control === undefined ? {} : { control }) })

export const accessReview = (control?: Record<string, unknown>) => ({
  schemaVersion: 1,
  id: 'access-review',
  name: 'Access review',
  version: '1.0.0',
  maintainer: 'Security team',
  description: 'Who can reach what.',
  rules: [check({ id: 'ledger-readers', severity: 'warn', appliesTo: ['ledger'], question: 'Who can read this ledger?', why: 'Access that nobody named is access nobody checks.' }, control)],
})

export const recoveryReadiness = (control?: Record<string, unknown>) => ({
  schemaVersion: 1,
  id: 'recovery-readiness',
  name: 'Recovery readiness',
  version: '2.1.0',
  maintainer: 'Platform team',
  description: 'What comes back, and from where.',
  rules: [check({ id: 'ledger-restore', severity: 'high', appliesTo: ['ledger'], question: 'What is restored from, and when was that last tried?', why: 'A backup nobody has restored from is a hope.' }, control)],
})

/** One ledger block of a type the drawing defines, with copies and backups enough that the core pack asks nothing of it, checked by the policies given. */
export const ledgerDrawing = (policies: readonly unknown[]) => ({
  version: 1,
  blocks: [LEDGER],
  nodes: [{ id: 'ledger', type: 'ledger', name: 'Orders ledger', props: { replicas: 2, backups: true } }],
  edges: [],
  policies,
})
