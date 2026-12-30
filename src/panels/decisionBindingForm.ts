import type { DatabaseAccessBinding } from '../model/databaseAccess.ts'
import { previewDatabaseAccess } from '../model/databaseAccess.ts'
import type { Interaction } from '../model/connections.ts'
import { bindingSentence, unknownReasonSentence } from '../io/decisionBindingSentences.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { blockName } from '../rules/decisionBindingWords.ts'

/*
 * What a binding means for the drawing as it stands, in lines a person reads before confirming one
 * (#1124) and under a decision that carries one. Every line comes from the merged evaluator, so the
 * preview before saving and the status after it say the same thing.
 */

/** What a connection says it does, in a sentence: a read-write line reads and writes. */
const said = (interaction: Interaction): string => (interaction === 'read-write' ? 'reads and writes' : interaction)

/** The connection `edgeId` names, as "Payments → Payments DB", or its id when the connection is gone. */
function edgeName(model: Model, edgeId: string): string {
  const edge = model.edges.find((one) => one.id === edgeId)
  return edge === undefined ? edgeId : `${blockName(model, edge.from)} → ${blockName(model, edge.to)}`
}

/** The same sentence, to follow a colon: its first letter small. */
function continued(sentence: string): string {
  return sentence.charAt(0).toLowerCase() + sentence.slice(1)
}

/**
 * What a pending binding means for the drawing: the sentence, then every connection into the database
 * it affects and whether it is allowed or conflicts, then why any connection could not be read, then
 * what is not checked. A binding the drawing cannot settle says why instead of a connection.
 */
export function bindingPreviewLines(model: Model, binding: DatabaseAccessBinding, packs?: readonly PackManifest[]): string[] {
  const preview = previewDatabaseAccess(model, '', binding, packs)
  const database = blockName(model, binding.databaseId)
  const lines = [bindingSentence(model, binding)]
  for (const one of preview.coverage) {
    lines.push(`${blockName(model, one.callerId)} → ${database} (${said(one.interaction)}) ${one.standing === 'allowed' ? 'is allowed.' : 'conflicts with this decision.'}`)
  }
  for (const unknown of preview.unknowns) {
    lines.push(unknown.edgeId === undefined ? unknownReasonSentence(unknown.reason) : `${edgeName(model, unknown.edgeId)}: ${continued(unknownReasonSentence(unknown.reason))}`)
  }
  if (preview.coverage.length > 0) lines.push(`Calls to ${blockName(model, binding.serviceId)}, other databases and code are not checked.`)
  return lines
}

/** What a bound decision says about the drawing now: the sentence, how many connections were checked and how many conflict, or why none could be. */
export function boundStatusLines(model: Model, binding: DatabaseAccessBinding, packs?: readonly PackManifest[]): string[] {
  const preview = previewDatabaseAccess(model, '', binding, packs)
  const lines = [bindingSentence(model, binding)]
  if (preview.coverage.length > 0) {
    const checked = preview.coverage.length
    const conflicts = preview.violations.length
    lines.push(`${checked} ${checked === 1 ? 'connection' : 'connections'} checked, ${conflicts} ${conflicts === 1 ? 'conflict' : 'conflicts'}`)
  }
  lines.push(...preview.unknowns.map((unknown) => unknownReasonSentence(unknown.reason)))
  return lines
}
