import type { CheckRecord } from '../../../src/model/policyRecords.ts'
import { policiesOf } from '../../../src/model/appliedPolicies.ts'
import { recordFingerprint } from '../../../src/rules/policyRecordStanding.ts'
import { decision, evidence, proposed, restrictedEvidence } from '../../../src/testing/policyRecords.ts'
import { nodeRegistry } from '../packs.ts'
import { reviewDiagram } from '../review.ts'
import { accessReview, ledgerDrawing, recoveryReadiness } from './policies.ts'

/* Records about two policies on one custom block, for the tests of what the command line and the MCP server say of them. */

export const TODAY = '2026-12-24'
export const READERS = { policy: 'access-review', check: 'ledger-readers', target: 'ledger' }
export const RESTORE = { policy: 'recovery-readiness', check: 'ledger-restore', target: 'ledger' }

/** Two ledgers that both policies ask about. The second has no records unless a test gives it some. */
export function twoLedgers(): Record<string, unknown> & { nodes: Record<string, unknown>[] } {
  const drawing = ledgerDrawing([accessReview(), recoveryReadiness()])
  return { ...drawing, nodes: [...drawing.nodes, { ...drawing.nodes[0]!, id: 'archive', name: 'Archive ledger' }] }
}

/** Returns records whose fingerprint is of the drawing as it is, as if each was written about it today. */
export async function asWrittenAbout(diagram: Record<string, unknown>, records: readonly CheckRecord[]): Promise<CheckRecord[]> {
  const { model } = await reviewDiagram(diagram, nodeRegistry(), { path: 'drawing.json', bytes: new Uint8Array(), revision: '' })
  return records.map((record) => {
    const check = policiesOf(model).find((policy) => policy.id === record.policy)?.rules.find((rule) => rule.id === record.check)
    const about = check === undefined ? null : recordFingerprint(model, check, record.target)
    return about === null ? record : { ...record, about }
  })
}

/** One of everything: a decision and evidence for one check, an exception and a proposal for the other, one that needs asking for, and one whose target is gone. */
export const EVERY_KIND = [
  evidence({ ...READERS, link: 'https://wiki.example.com/access', goodUntil: '2027-03-31' }),
  decision({ ...READERS }),
  proposed({ ...RESTORE, id: 'r2', says: 'contradicts', words: 'No restore is written down.' }),
  decision({ ...RESTORE, id: 'd2', by: 'Ravi', decision: 'exception', reason: 'The restore is tried in January.', until: '2026-12-01' }),
  restrictedEvidence({ ...READERS, id: 'r3', target: 'archive' }),
  decision({ ...READERS, id: 'd3', target: 'gone', reason: 'The old ledger had one reader.' }),
]
