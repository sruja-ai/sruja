import { revisionDiff, type RevisionRow } from '../io/revisionDiff.ts'
import { planRestore, type Selection } from '../io/selectiveRestore.ts'
import type { PlanBundle } from '../io/planBundle.ts'

export type PickedChange = Selection & Pick<RevisionRow, 'label' | 'change'>
type Revision = NonNullable<PlanBundle['revisions']>[number]

export function settingName(kind: Selection['kind'], key: string) {
  return kind === 'connection' && ['interaction', 'call'].includes(key) ? 'interaction and call' : key
}

export function description(item: PickedChange) {
  const action = item.setting !== undefined ? 'Restore ' + settingName(item.kind, item.setting) + ' for'
    : item.change === 'removed' ? 'Remove' : item.change === 'added' ? 'Add' : 'Restore'
  const label = item.kind === 'connection' ? item.label : '“' + item.label + '”'
  return action + ' ' + label + ' on ' + (item.side === 'current' ? 'Current' : 'Target')
}

export function reviewSelection(open: PlanBundle, revision: Revision, picked: PickedChange[]) {
  const { pair, required } = planRestore(open, revision, picked)
  const dependencies: PickedChange[] = []
  for (const side of ['current', 'target'] as const) {
    const extra = required.filter(row => row.side === side)
    if (!extra.length) continue
    const changes = revisionDiff(open[side].model, pair[side].model)
    const labels = new Map(changes.rows.map(row => [row.kind + ':' + row.id, row]))
    for (const item of extra) {
      const row = labels.get(item.kind + ':' + item.id)
      if (!row) throw new Error('Could not preview a dependency. Reopen the revision.')
      dependencies.push({ ...row, ...item })
    }
  }
  return { pair, dependencies, open }
}
