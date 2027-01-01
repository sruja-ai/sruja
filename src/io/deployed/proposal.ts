import { DEPLOYED_SOURCE } from '../../model/evidence.ts'
import { isRecord } from '../../model/guards.ts'
import { calendarToday } from '../../model/today.ts'
import type { Model } from '../../model/types.ts'
import type { PackManifest } from '../../packs/types.ts'
import { markProposalEvidence } from '../proposalEvidence.ts'
import type { ProposedChange, ProposalItem } from '../proposedChange.ts'
import { applyDeployedChanges, deployedRecordOf, valueChangeId, type AcceptedDeployed, type DeployedDiff } from './diff.ts'

const isUnknownValue = (value: unknown): boolean =>
  value == null ||
  (typeof value === 'string' && /^(?:unknown|\?|tbd|unspecified)?$/i.test(value.trim())) ||
  (Array.isArray(value) && value.some(isUnknownValue)) ||
  (isRecord(value) && Object.values(value).some(isUnknownValue))

/** Absence in a partial inventory and possible renames always require a separate human choice. */
export function deployedProposal(base: Model, diff: DeployedDiff, packs: readonly PackManifest[], scope: string, source: string): ProposedChange {
  const items: ProposalItem[] = []
  const actions: { kind: keyof AcceptedDeployed; id: string; needs: string[] }[] = []
  function add(kind: keyof AcceptedDeployed, id: string, label: string, detail: string, unverified: boolean, needs: string[] = []) {
    items.push({ label, detail, unverified, manual: kind !== 'values', optional: kind === 'renames' || kind === 'removeEdges' || kind === 'removeNodes' })
    actions.push({ kind, id, needs })
  }
  for (const change of diff.changedValues) {
    add('values', valueChangeId(change), change.current.name + ' · ' + change.label,
      (JSON.stringify(change.from) ?? 'unknown') + ' → ' + JSON.stringify(change.to),
      isUnknownValue(change.to))
  }
  for (const node of diff.addedNodes) add('addNodes', node.id, 'Add ' + node.name, node.type + ' · ' + JSON.stringify(node.props), true)
  for (const edge of diff.addedEdges) {
    const needs = [edge.fromKey, edge.toKey].filter(key => key.startsWith('dep:')).map(key => key.slice(4))
    if (needs.every(id => diff.addedNodes.some(node => node.id === id))) {
      add('addEdges', edge.edge.id, 'Connect ' + edge.fromName + ' → ' + edge.toName, 'Accept both endpoints first.', true, needs)
    }
  }
  for (const option of diff.renameOptions) add('renames', option.deployed.name, 'Rename ' + option.current.name, option.deployed.name, true)
  for (const { edge, fromName, toName } of diff.missingEdges) add('removeEdges', edge.id, 'Remove ' + fromName + ' → ' + toName, 'Absent from this file only.', true)
  for (const node of diff.missingNodes) add('removeNodes', node.id, 'Remove ' + node.name, 'Also removes its connections. Check that the file is complete.', true)
  const at = calendarToday()
  return {
    base, source, items, operations: actions,
    build(selected) {
      if (!selected.size) return base
      const choices: Partial<Record<keyof AcceptedDeployed, Set<string>>> = {}
      for (const index of selected) {
        const { kind, id } = actions[index]!
        const ids = choices[kind] ?? new Set<string>()
        ids.add(id)
        choices[kind] = ids
      }
      for (const index of selected) {
        if (actions[index]!.needs.some(id => !choices.addNodes?.has(id))) throw new Error('Accept the missing endpoint blocks with this connection.')
      }
      const next = applyDeployedChanges(base, diff, choices, packs)
      const marked = markProposalEvidence(base, next, () => ({ origin: 'imported', tool: DEPLOYED_SOURCE })) as Model
      return { ...marked, deployed: deployedRecordOf(diff, choices, base.deployed, { scope, at }) }
    },
  }
}
