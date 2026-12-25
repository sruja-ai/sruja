import { resolveAbout } from '../model/about.ts'
import { responsibilityLines } from '../model/responsibilities.ts'
import type { Model, ModelNode } from '../model/types.ts'

/** Find the closest changed default, even when a block inherits through several groups. */
function changedAncestor(node: ModelNode, nodes: Map<string, ModelNode>, changed: Set<string>): string | undefined {
  const seen = new Set<string>()
  let id = node.parent
  while (id !== undefined && !seen.has(id)) {
    if (changed.has(id)) return id
    seen.add(id)
    const group = nodes.get(id)
    // An explicit owner stops inheritance, even if this group was just added.
    if (group?.about?.owner) break
    id = group?.parent
  }
  return undefined
}

function ownerGroup(owner: ReturnType<typeof resolveAbout>['owner']): string | undefined {
  return owner?.source.kind === 'group' ? owner.source.id : undefined
}

export function ownershipOf(before: Model, after: Model): string[] {
  const lines: string[] = []
  const previous = new Map(before.nodes.map((node) => [node.id, node]))
  const current = new Map(after.nodes.map((node) => [node.id, node]))
  // Preserve first-match resolution if an unchecked snapshot contains duplicate IDs.
  const beforeLookup = previous.size === before.nodes.length ? previous : before.nodes
  const afterLookup = current.size === after.nodes.length ? current : after.nodes
  const previousOwner = (id: string) => resolveAbout(beforeLookup, before.about, id).owner
  const currentOwner = (id: string) => resolveAbout(afterLookup, after.about, id).owner
  const tally = (count: number) => `${count} block${count === 1 ? '' : 's'} changed owner`
  const owner = after.about?.owner
  const defaultChanged = (before.about?.owner ?? '') !== (owner ?? '')

  // A nested group that only inherits a change belongs in its parent's count.
  const hierarchyChanged = after.nodes.some((node) => node.type === 'group' && previous.get(node.id)?.parent !== node.parent)
  const groups = after.nodes.filter((node) => {
    if (node.type !== 'group') return false
    const old = previous.get(node.id)
    if (old?.type !== 'group') return false
    if (old.about?.owner !== node.about?.owner) return previousOwner(node.id)?.value !== currentOwner(node.id)?.value
    if (old.parent === node.parent || node.about?.owner) return false
    // Reparenting inside the same default is not a separate change of ownership.
    const from = previousOwner(node.id)
    const to = currentOwner(node.id)
    return from?.value !== to?.value && ownerGroup(from) !== ownerGroup(to)
  })
  const removed = before.nodes.filter((node) => node.type === 'group' && !current.has(node.id))
  const changedIds = new Set(groups.map((group) => group.id))
  const removedIds = new Set(removed.map((group) => group.id))
  const counts = new Map<string, number>()
  const newGroupTransfers = new Map<string, { lineIndex: number; count: number }>()
  let defaultCount = 0
  for (const node of after.nodes) {
    const old = previous.get(node.id)
    if (!old || node.type === 'group' || node.about?.owner || old.about?.owner) continue
    if (!defaultChanged && !hierarchyChanged && !groups.length && !removed.length && old.parent === node.parent) continue
    const from = previousOwner(node.id)
    const to = currentOwner(node.id)
    if (from?.value === to?.value) continue

    // Group membership alone does not establish where the owner came from.
    const priorGroup = ownerGroup(from)
    const nextGroup = ownerGroup(to)
    if (defaultChanged && !priorGroup && !nextGroup) {
      defaultCount++
      continue
    }

    // A shared owner source takes precedence over a reparented ancestor.
    const sharedOwner = priorGroup !== undefined && priorGroup === nextGroup && changedIds.has(priorGroup)
      ? priorGroup
      : undefined
    const removedOwner = priorGroup && removedIds.has(priorGroup) && !nextGroup ? priorGroup : undefined
    const group = sharedOwner ?? changedAncestor(node, current, changedIds) ?? removedOwner
    if (group) {
      counts.set(group, (counts.get(group) ?? 0) + 1)
      continue
    }

    if (to?.source.kind === 'group' && !previous.has(to.source.id)) {
      const transfer = newGroupTransfers.get(to.source.id)
      if (transfer) {
        transfer.count++
        lines[transfer.lineIndex] = `group "${to.source.name}" is owned by "${to.value}". ${tally(transfer.count)}`
        continue
      }
      newGroupTransfers.set(to.source.id, { lineIndex: lines.length, count: 1 })
    }
    lines.push(to ? `${node.name} is now owned by "${to.value}"` : `${node.name} no longer has an owner`)
  }
  if (defaultChanged) {
    const change = owner ? `changed to "${owner}"` : 'was removed'
    lines.push(`the diagram’s default owner ${change}. ${tally(defaultCount)}`)
  }
  for (const group of groups) {
    const next = currentOwner(group.id)?.value
    const change = next ? `changed owner to "${next}"` : 'no longer has an owner'
    lines.push(`group "${group.name}" ${change}. ${tally(counts.get(group.id) ?? 0)}`)
  }
  for (const group of removed) {
    const count = counts.get(group.id)
    if (count) lines.push(`group "${group.name}" was removed. ${tally(count)}`)
  }
  // diffDesigns separates renamed blocks from property edits. Owners follow the stable block ID.
  for (const node of after.nodes) {
    const old = previous.get(node.id)
    if (!old || node.type === 'group' || old.about?.owner === node.about?.owner) continue
    const now = node.about?.owner
    lines.push(now ? `${node.name} is now owned by "${now}"` : `${node.name} no longer names an owner of its own`)
  }
  const [was, is] = [before, after].map((side) => new Set(responsibilityLines(side.responsibilities))) as [Set<string>, Set<string>]
  for (const line of was) if (!is.has(line)) lines.push(`${line} (removed)`)
  for (const line of is) if (!was.has(line)) lines.push(`${line} (added)`)
  return lines
}
