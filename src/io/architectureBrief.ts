import { standInRef } from '../model/standIn.ts'
import type { Model } from '../model/types.ts'
import { assistantBlocks, type AssistantScope } from './assistantContext.ts'
import { safeLabel } from './assistantLabel.ts'

type Drawing = { id: string; model: Model }
type Current = Drawing & { selected: string[]; scope: AssistantScope }
const MAX_BRIEF = 3000

/** Supplement two approved previews. Never look up another diagram or infer an identity from names. */
export function architectureBrief(current: Current, related: Drawing | null, decisions: boolean) {
  if (!related && !decisions) return { text: '', partial: false }
  const lines: string[] = []
  let remaining = MAX_BRIEF
  let partial = false
  function add(line: string) {
    if (line.length > remaining) {
      partial = true
      return false
    }
    lines.push(line)
    remaining -= line.length + 1
    return true
  }

  const views = [
    { ...current, label: 'Current' },
    ...(related && related.id !== current.id
      ? [{ ...related, label: 'Related', selected: [], scope: 'diagram' as const }]
      : []),
  ].map(view => ({ ...view, blocks: assistantBlocks(view.model, view.selected, view.scope) }))
  for (const view of views) {
    const { numbers } = view.blocks
    partial ||= view.blocks.partial
    const other = views.find(candidate => candidate !== view)
    if (!other?.blocks.numbers.size) continue
    for (const node of view.blocks.nodes) {
      const n = numbers.get(node.id)
      if (!n) continue
      const source = view.label + ' block ' + n
      const target = other.label.toLowerCase()
      if (node.opens === other.id) add(source + ' opens the ' + target + ' diagram.')
      const ref = standInRef(node)
      if (ref?.diagram !== other.id) continue
      const original = other.blocks.numbers.get(ref.block)
      if (original) add(source + ' stands in for ' + target + ' block ' + original + '.')
    }
  }
  if (decisions) for (const view of views) {
    const { numbers } = view.blocks
    if (!numbers.size) continue
    for (const decision of view.model.decisions ?? []) {
      if (decision.status !== 'accepted') continue
      const whole = decision.target === 'diagram'
      const n = numbers.get(decision.target)
      if (whole ? view.scope !== 'diagram' : !n) continue
      const statement = decision.statement.trim()
      // Never truncate a decision. A missing qualification can reverse what was agreed.
      if (!statement || statement.length > 400 || !safeLabel(statement)) {
        partial = true
        continue
      }
      const subject = whole ? 'diagram' : 'block ' + n
      if (!add(view.label + ' ' + subject + ' accepted decision: ' + JSON.stringify(statement))) break
    }
  }
  return { text: lines.join('\n'), partial }
}
