import type { Model } from '../model/types.ts'
import type { Finding } from '../rules/types.ts'

/*
 * Naming for review findings, shared by the places that show what a question or a check is about:
 * the review comparison, the design notes and the policy sheet.
 */

/** The name of what each finding points at: the block's name, the connection's ends as "from → to", or the bare id when neither is in the drawing. */
export function namesOfTargets(model: Model, findings: readonly Pick<Finding, 'targetId'>[]): string[] {
  return findings.map((finding) => {
    const block = model.nodes.find((candidate) => candidate.id === finding.targetId)
    if (block) return block.name
    const connection = model.edges.find((candidate) => candidate.id === finding.targetId)
    if (connection) {
      const from = model.nodes.find((candidate) => candidate.id === connection.from)?.name ?? connection.from
      const to = model.nodes.find((candidate) => candidate.id === connection.to)?.name ?? connection.to
      return `${from} → ${to}`
    }
    return finding.targetId
  })
}
