import { isNote } from '../model/notes.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import { endsMoved, sameValue } from './designDiff.ts'

export type RevisionRow = {
  id: string
  kind: 'block' | 'connection'
  change: 'added' | 'removed' | 'changed'
  label: string
  details: string[]
}

// Keep note bodies, external URLs, evidence authors and raw setting values out of the summary.
function title(text: string) {
  const clean = text.replace(/\b(?:[a-z][\w+.-]{0,30}:\/\/|mailto:|www\.)\S+/gi, '[link]').trim()
  return clean.length > 100 ? clean.slice(0, 99) + '…' : clean
}

function blockLabel(node: ModelNode) {
  return isNote(node) ? 'Note' : title(node.name) || node.type
}

function index(model: Model) {
  const blocks = new Map(model.nodes.map(node => [node.id, node]))
  const links = new Map(model.linkedSystems?.map(link => [link.block, link]))
  const name = (id: string) => {
    const node = blocks.get(id)
    return node ? blockLabel(node) : 'Unknown block'
  }
  const ends = (edge: ModelEdge) => name(edge.from) + ' → ' + name(edge.to)
  return { blocks, links, ends, edges: new Map(model.edges.map(edge => [edge.id, edge])) }
}

function changedKeys(before: Record<string, unknown>, after: Record<string, unknown>) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => !sameValue(before[key], after[key]))
}

const fields = new Map(Object.entries({
  type: 'Block type', notes: 'Notes', parent: 'Group', layer: 'Layer', outline: 'Shape', views: 'Views',
  opens: 'Linked diagram', standIn: 'Reference', about: 'About', externalLinks: 'External links',
  concerns: 'Concerns', evidence: 'Evidence', line: 'Line style', label: 'Label',
}))

function details(before: ModelNode | ModelEdge, after: ModelNode | ModelEdge) {
  return changedKeys(before, after).flatMap(key => {
    if (key === 'name' || key === 'from' || key === 'to') return []
    if (key === 'locked') return ['locked' in after && after.locked ? 'Locked' : 'Unlocked']
    if (key === 'props') {
      const keys = changedKeys(before.props, after.props)
      return ['Settings · ' + keys.slice(0, 4).map(title).join(', ') + (keys.length > 4 ? '…' : '')]
    }
    return [fields.get(key) ?? 'Other fields']
  })
}

function compare<T extends { id: string }>(kind: RevisionRow['kind'], before: Map<string, T>, after: Map<string, T>,
  label: (item: T, removed: boolean) => string, changes: (a: T, b: T) => string[]) {
  const rows: RevisionRow[] = []
  for (const item of after.values()) {
    const original = before.get(item.id)
    const info = original ? changes(original, item) : []
    if (!original || info.length) rows.push({ id: item.id, kind, change: original ? 'changed' : 'added',
      label: label(item, false), details: [...new Set(info)] })
  }
  for (const item of before.values()) {
    if (!after.has(item.id)) rows.push({ id: item.id, kind, change: 'removed', label: label(item, true), details: [] })
  }
  return rows
}

const modelFields = new Map(Object.entries({
  flows: 'Flows', comments: 'Comments', layers: 'Layers', packs: 'Packs', decisions: 'Decisions',
  checked: 'Review', reviewBaseline: 'Review baseline', dismissed: 'Dismissed questions', dismissalNotes: 'Dismissal notes',
  policies: 'Policies', policyRecords: 'Policy records', blocks: 'Custom blocks', blockShapes: 'Block shapes',
  blockSources: 'Block sources', externalLinks: 'External links', enabledRules: 'Enabled rules', overview: 'Overview',
  responsibilities: 'Responsibilities', decisionBindings: 'Decision links', about: 'About', concerns: 'Concerns',
  level: 'Level', deployed: 'Deployment', resourceMatches: 'Resource matches', challenge: 'Challenge',
}))

function reordered<T>(a: Map<string, T>, b: Map<string, T>) {
  return !sameValue([...a.keys()].filter(id => b.has(id)), [...b.keys()].filter(id => a.has(id)))
}

/** Direction is the effect of restoring the preview. Revisions share IDs, even across renames and rewiring. */
export function revisionDiff(before: Model, after: Model): { rows: RevisionRow[]; other: string[] } {
  const a = index(before)
  const b = index(after)
  const blocks = compare('block', a.blocks, b.blocks, blockLabel, (from, to) => {
    const info = details(from, to)
    if (from.name !== to.name) info.unshift(isNote(from) || isNote(to) ? 'Note text' : blockLabel(from) + ' → ' + blockLabel(to))
    if (!sameValue(a.links.get(from.id), b.links.get(to.id))) info.push('Linked system')
    const old = before.layout[from.id]
    const next = after.layout[to.id]
    if (old?.x !== next?.x || old?.y !== next?.y) info.push(old && next ? 'Position (' + old.x + ', ' + old.y + ') → (' + next.x + ', ' + next.y + ')' : 'Position')
    if (old?.w !== next?.w || old?.h !== next?.h) info.push(old && next ? 'Size ' + old.w + ' × ' + old.h + ' → ' + next.w + ' × ' + next.h : 'Size')
    return info
  })
  const connections = compare('connection', a.edges, b.edges, (edge, removed) =>
    (removed ? a : b).ends(edge) + (edge.label ? ' “' + title(edge.label) + '”' : ''), (from, to) => {
    const info = details(from, to)
    if (endsMoved({ before: from, after: to })) info.unshift('Previously ' + a.ends(from))
    if (!sameValue(before.edgeLayout?.[from.id], after.edgeLayout?.[to.id])) info.push('Routing')
    return info
  })
  const other = new Set<string>()
  if (reordered(a.blocks, b.blocks)) other.add('Block order')
  if (reordered(a.edges, b.edges)) other.add('Connection order')
  const indexed = new Set(['nodes', 'edges', 'layout', 'edgeLayout', 'linkedSystems'])
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!indexed.has(key) && !sameValue(before[key], after[key])) other.add(modelFields.get(key) ?? 'Other diagram settings')
  }
  return { rows: [...blocks, ...connections], other: [...other] }
}
