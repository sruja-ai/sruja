// Two policies that ask about one custom block, and records about their checks, for the tests of `policyRecords`.
import type { CheckDecision, CheckEvidence, RecordFingerprint } from '../model/policyRecords.ts'
import type { Model } from '../model/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { edge, model, node } from './fixtures.ts'

const policy = (id: string, checkId: string): Policy => ({
  schemaVersion: 1,
  id,
  name: id,
  version: '1.0.0',
  maintainer: 'Security team',
  description: 'What our team asks.',
  rules: [{ id: checkId, severity: 'warn', appliesTo: ['ledger'], question: 'Who can read this ledger?', why: 'Access that nobody named is access nobody checks.' }],
})

/** The two policies use the same check id, so only the policy id tells their records apart. */
export const ACCESS = policy('access', 'readers')
export const RECOVERY = policy('recovery', 'readers')

export const ledgerModel = (): Model => ({
  ...model(
    [node('api', 'service'), node('ledger', 'ledger', { backups: true }), node('archive', 'ledger', { backups: true })],
    [edge('api', 'ledger', { interaction: 'reads' }, 'e1'), edge('api', 'archive', { interaction: 'writes' }, 'e2')],
  ),
  blocks: [{ type: 'ledger', label: 'Ledger', colour: '#123456', category: 'Data', extends: 'database' }],
  policies: [ACCESS, RECOVERY],
})

/** A fingerprint that reads, for tests that do not look at what it is of. */
export const ANY_FINGERPRINT: RecordFingerprint = { check: '00000000-1', type: '00000000-1', properties: '00000000-1', connections: '00000000-1' }

const common = { policy: 'access', check: 'readers', target: 'ledger', about: ANY_FINGERPRINT, at: '2026-12-01T09:00:00Z', by: 'Asha' }

export const evidence = (patch: object = {}): CheckEvidence => ({ ...common, id: 'r1', kind: 'evidence', says: 'supports', words: 'The access list of November.', ...patch }) as CheckEvidence

export const restrictedEvidence = (patch: object = {}): CheckEvidence => ({ ...common, id: 'r1', kind: 'evidence', says: 'supports', restricted: true, ask: 'Security team, room 4', ...patch }) as CheckEvidence

export const proposed = (patch: object = {}): CheckEvidence => evidence({ by: { agent: 'review-agent', revision: 'sha256:0a1b' }, ...patch })

export const decision = (patch: object = {}): CheckDecision => ({ ...common, id: 'd1', kind: 'decision', decision: 'accepted', reason: 'Two people can read it.', ...patch }) as CheckDecision
