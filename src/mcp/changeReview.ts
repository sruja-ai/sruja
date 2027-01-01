import { mergeFindings, runRules } from '../rules/engine.ts'
import { namesOfTargets } from '../io/targetName.ts'
import type { HostedChange } from '../io/hostedDraft.ts'
import { parseDrawingValue } from '../io/parseDrawing.ts'
import { checkedDraft, consequences, handoffProposal } from '../io/proposedChange.ts'
import { withCall } from '../model/connections.ts'
import { packRegistry, packsOfModel } from '../packs/appRegistry.ts'
import { takenIds } from '../model/defaults.ts'
import { noteHeight, noteLines } from '../model/notes.ts'
import { AI_DRAFT_SOURCE } from '../model/evidence.ts'
import type { Model } from '../model/types.ts'

export type ChangeReview = { change: HostedChange; base: unknown; version: number; name: string }

export async function prepareReview({ change, base, version, name }: ChangeReview) {
  const read = await parseDrawingValue(base, packRegistry)
  if (!read.ok || read.warnings.length || read.leftOut.length || read.others.length || read.resourceMatchConflicts) {
    throw new Error('This diagram cannot be reviewed independently without losing context. Review the original system instead.')
  }
  const model = read.model
  const operations = [
    ...change.addBlocks.map(value => ({ op: 'add', target: 'block', value })),
    ...change.addConnections.map(({ interaction, ...edge }) => ({
      op: 'add', target: 'connection', value: { ...edge, props: withCall({ interaction }) },
    })),
    ...change.removeConnections.map(id => ({ op: 'remove', target: 'connection', id })),
  ]
  // The owner endpoint rechecks the pinned publication and returns the model with its proposal.
  const { baseRevision } = change
  const plan = await handoffProposal(model, { baseRevision, proposal: { patchVersion: 1, operations } }, { model, value: baseRevision })
  const packs = packsOfModel(model)
  const labels = new Map(model.nodes.map(node => [node.id, node.name]))
  for (const block of change.addBlocks) labels.set(block.id, block.name)
  const describe = (e: { from: string; to: string; label?: string }) =>
    [labels.get(e.from), '→', labels.get(e.to), e.label].filter(Boolean).join(' ')
  // diagramProposal groups by target and sorts each group by ID.
  const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  const edits = [
    ...[...change.addBlocks].sort(byId).map(b => 'Add ' + b.name + ' (' + b.type + ')'),
    ...[...change.addConnections].sort(byId).map(e => 'Add ' + describe(e) + ' (' + e.interaction + ')'),
    ...[...change.removeConnections].sort().map(id => 'Remove ' + describe(model.edges.find(e => e.id === id)!)),
  ]
  return {
    edits, packs, base: model,
    async preview(selected: Set<number>) {
      const next = await checkedDraft(plan, selected, packs)
      const blockers = mergeFindings(runRules(next, packs, { includeDismissed: true }).filter(f => f.kind === 'invariant'))
        .map(q => ({ question: q.question, targets: namesOfTargets(next, q.findings).join(', '), why: q.why }))
      return { next, effect: consequences(model, next, packs), blockers }
    },
    copy(next: Model) {
      const ids = takenIds(next)
      let id = 'note:proposal'
      while (ids.has(id)) id += '1'
      const text = ['AI proposal for ' + name + ' · version ' + version, change.proposal,
        ...(change.sources ?? []).map(source => 'Unverified source — ' + source),
        ...(change.questions ?? []).map(q => '• ' + q)].join('\n')
      const bottom = Object.values(next.layout).reduce((max, box) => Math.max(max, box.y + box.h), 0)
      const copy = { ...next, teamContext: true, nodes: [...next.nodes, { id, type: 'note', name: text, props: {}, evidence: { '': { origin: 'generated' as const, tool: AI_DRAFT_SOURCE } } }],
        layout: { ...next.layout, [id]: { x: 0, y: bottom + 48, w: 480, h: noteHeight(noteLines(text, 480)) } } }
      delete copy.checked
      return copy
    },
  }
}
