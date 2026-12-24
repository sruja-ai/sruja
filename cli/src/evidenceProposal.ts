import { randomUUID } from 'node:crypto'
import { policiesOf } from '../../src/model/appliedPolicies.ts'
import { isRecord } from '../../src/model/guards.ts'
import { policyRecordProblem } from '../../src/model/policyRecords.ts'
import type { CheckEvidence } from '../../src/model/policyRecords.ts'
import { recordFingerprint } from '../../src/rules/policyRecordStanding.ts'
import { shapeProblems } from './limits.ts'
import { InputError } from './readInput.ts'
import type { Review } from './review.ts'

/* Evidence an agent proposes for a policy check. It comes back as a finished record for a person to add, and nothing here writes. */

/** The most pieces of evidence one preview takes. */
export const MAX_PROPOSED_EVIDENCE = 100
export const MAX_LINK_CHARS = 500

/** What an agent may say. All else in the record is worked out here, so an agent can write no decision, author, date or fingerprint. */
const AGENT_FIELDS = new Set(['agent', 'policy', 'check', 'target', 'says', 'words', 'link', 'goodUntil', 'restricted', 'ask'])

/**
 * Returns a record for each piece of evidence, about the file as it was read, whatever change is proposed beside it.
 * Throws InputError when one names something the file does not have, says what is not an agent's to say, or would not read.
 */
export function proposedEvidence({ model, file }: Pick<Review, 'model' | 'file'>, proposals: unknown, today: string): CheckEvidence[] {
  if (!Array.isArray(proposals) || proposals.length === 0 || proposals.length > MAX_PROPOSED_EVIDENCE) throw new InputError(`evidence: must be a list of 1 to ${MAX_PROPOSED_EVIDENCE} entries`)
  const shape = shapeProblems({ evidence: proposals })
  if (shape.length > 0) throw new InputError(shape)

  return proposals.map((proposal: unknown, at) => {
    const refuse = (reason: string): never => {
      throw new InputError(`evidence[${at}]${reason}`)
    }
    if (!isRecord(proposal)) return refuse(': must be an object')
    const unknown = Object.keys(proposal).find((field) => !AGENT_FIELDS.has(field))
    if (unknown !== undefined) return refuse(`: "${unknown}" is not for an agent to say`)
    const { agent, ...said } = proposal
    const rule = policiesOf(model).find((policy) => policy.id === said.policy)?.rules.find((check) => check.id === said.check)
    if (rule === undefined) return refuse(': names a policy or check the file does not have')
    const about = recordFingerprint(model, rule, String(said.target))
    if (about === null) return refuse('.target: is not a block or connection of the file')
    if (typeof said.link === 'string' && said.link.length > MAX_LINK_CHARS) return refuse(`.link: must be at most ${MAX_LINK_CHARS} characters`)
    // Records that share an id are not used, and two previews do not know of each other, so the id is random.
    const record = { ...said, id: randomUUID(), kind: 'evidence', by: { agent, revision: file.revision }, at: today, about }
    const problem = policyRecordProblem(record)
    return problem === null ? (record as unknown as CheckEvidence) : refuse(problem)
  })
}
