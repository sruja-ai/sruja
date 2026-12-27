import { policiesOf } from '../model/appliedPolicies.ts'
import { stableText } from '../model/stableText.ts'
import type { Model } from '../model/types.ts'

export type PortfolioPolicy = { id: string; name: string; version: string; diagrams: number; conflict: boolean }

/** Inventory applied policies across diagrams, detecting definitions that silently disagree. */
export function portfolioPolicies(models: readonly Pick<Model, 'policies'>[]): PortfolioPolicy[] {
  const entries = new Map<string, { id: string; name: string; version: string; diagrams: number; definitions: Set<string> }>()
  for (const model of models) {
    const seen = new Set<string>()
    for (const policy of policiesOf(model)) {
      const key = JSON.stringify([policy.id, policy.version])
      if (seen.has(key)) continue
      seen.add(key)
      let entry = entries.get(key)
      if (entry === undefined) {
        entry = { id: policy.id, name: policy.name, version: policy.version, diagrams: 0, definitions: new Set() }
        entries.set(key, entry)
      }
      entry.diagrams++
      entry.definitions.add(stableText(policy))
    }
  }
  return [...entries.values()].map(({ definitions, ...row }) => ({ ...row, conflict: definitions.size > 1 }))
    .sort((a, b) => a.id.localeCompare(b.id) || a.version.localeCompare(b.version))
}
