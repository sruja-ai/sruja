import type { DraftCheck } from '../io/hostedDraft.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { AI_DRAFT_SOURCE } from './evidence.ts'
import { withCall } from './connections.ts'
import { DEFAULT_SIZE, emptyModel } from './defaults.ts'
import { readExternalUrl } from './externalLinks.ts'
import { noteHeight, noteLines } from './notes.ts'
import type { EvidenceRecord, Model } from './types.ts'
import { InputError } from '../io/inputError.ts'

export type Draft = {
  proposal: string
  questions?: string[]
  checks?: DraftCheck[]
  blocks: { id: string; name: string; type: string; source?: string; notes?: string; docsUrl?: string; schemaUrl?: string }[]
  connections: { from: string; to: string; source?: string; label?: string; interaction?: string }[]
}

function evidence(source?: string): EvidenceRecord {
  if (!source) return { '': { origin: 'generated', tool: AI_DRAFT_SOURCE } }
  return { '': {
    origin: 'inferred', tool: AI_DRAFT_SOURCE, certainty: 'assumed',
    reviewHistory: [{ state: 'assumed', source, by: 'AI draft', at: new Date().toISOString() }],
  } }
}

function reference(label: string, address: string) {
  const result = readExternalUrl(address)
  if (!result.ok) throw new InputError(label + ' needs a complete HTTP(S) URL without credentials.')
  return { label, url: result.url }
}

// Place each layer after its predecessors. Break cycles in input order so each iteration makes progress.
function arrange(model: Model, top: number) {
  const remaining = new Set(model.nodes.map(node => node.id))
  const layers: string[][] = []
  while (remaining.size) {
    const blocked = new Set(model.edges.filter(edge => remaining.has(edge.from)).map(edge => edge.to))
    const layer = [...remaining].filter(id => !blocked.has(id))
    if (!layer.length) layer.push([...remaining][0]!)
    layers.push(layer)
    for (const id of layer) remaining.delete(id)
  }
  // Centre fan-outs around the request path and leave space for labelled branches.
  const rows = Math.max(...layers.map(layer => layer.length))
  for (const [column, layer] of layers.entries()) {
    const x = column * (DEFAULT_SIZE.w + 180)
    for (const [row, id] of layer.entries()) {
      const y = top + (row + (rows - layer.length) / 2) * (DEFAULT_SIZE.h + 96)
      model.layout[id] = { x, y, ...DEFAULT_SIZE }
    }
  }
}

export function matchingBlocks({ blocks, connections }: Draft, { blockType, incoming, outgoing }: DraftCheck) {
  return blocks.filter(block => block.type === blockType
    && (!incoming || connections.some(edge => edge.to === block.id && (edge.interaction ?? 'unspecified') === incoming))
    && (!outgoing || connections.some(edge => edge.from === block.id && (edge.interaction ?? 'unspecified') === outgoing)))
}

// Do not seed a new review with unrelated or repeated questions.
export function relevantChecks(draft: Draft): DraftCheck[] {
  const seen = new Set<string>()
  return (draft.checks ?? []).filter(check => {
    const key = check.question.trim().toLowerCase()
    if (seen.has(key) || !matchingBlocks(draft, check).length) return false
    seen.add(key)
    return true
  })
}

// Compile only the small set of graph filters exposed to the assistant. No arbitrary
// policy input, executable code, severity overrides, controls or rule suppression.
function suggestedChecks(checks: DraftCheck[]): Policy {
  return {
    schemaVersion: 1, id: 'ai-draft', name: 'AI review suggestions', version: '1.0.0', maintainer: 'AI assistant',
    description: 'Optional questions for this design. Review and remove any that are irrelevant.',
    rules: checks.map(({ blockType, incoming, outgoing, question, why, suggestion }, index) => ({
      id: 'question-' + (index + 1), appliesTo: [blockType], severity: 'info', kind: 'advisory',
      question, why, ...(suggestion && { suggestion }),
      ...((incoming || outgoing) && { when: {
        ...(incoming && { hasIncoming: { prop: 'interaction', eq: incoming } }),
        ...(outgoing && { hasOutgoing: { prop: 'interaction', eq: outgoing } }),
      } }),
    })),
  }
}

export function buildDraft(args: Draft): Model {
  const model = emptyModel()
  model.overview = { purpose: 'AI draft for human review — ' + args.proposal }
  const checks = relevantChecks(args)
  if (checks.length) model.policies = [suggestedChecks(checks)]
  const ids = new Set<string>()
  for (const { id, type, name, source, notes, docsUrl, schemaUrl } of args.blocks) {
    if (ids.has(id) || Object.hasOwn(Object.prototype, id)) throw new InputError('Use unique, non-reserved block ids.')
    ids.add(id)
    const links = []
    if (docsUrl) links.push(reference('Documentation', docsUrl))
    if (schemaUrl) links.push(reference('Database schema', schemaUrl))
    model.nodes.push({ id, type, name, props: {}, evidence: evidence(source), ...(notes && { notes }), ...(links.length && { externalLinks: links }) })
  }
  for (const [index, { from, to, source, label, interaction = 'unspecified' }] of args.connections.entries()) {
    if (!ids.has(from) || !ids.has(to) || from === to) throw new InputError('Connection ' + (index + 1) + ' needs two distinct block ids from blocks.')
    model.edges.push({ id: 'edge:' + (index + 1), from, to, props: withCall({ interaction }), evidence: evidence(source), ...(label && { label }) })
  }
  const name = ['AI draft for human review', ...(args.questions ?? []).map(q => '• ' + q)].join('\n')
  const w = 480
  const h = noteHeight(noteLines(name, w))
  arrange(model, h + 48)
  model.nodes.push({ id: 'note:proposal', type: 'note', name, props: {}, evidence: evidence() })
  model.layout['note:proposal'] = { x: 0, y: 0, w, h }
  return model
}
