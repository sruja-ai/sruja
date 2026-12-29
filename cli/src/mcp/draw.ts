import { AI_DRAFT_SOURCE } from '../../../src/model/evidence.ts'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { withCall } from '../../../src/model/connections.ts'
import { DEFAULT_SIZE, emptyModel } from '../../../src/model/defaults.ts'
import { readExternalUrl } from '../../../src/model/externalLinks.ts'
import { noteHeight, noteLines } from '../../../src/model/notes.ts'
import type { EvidenceRecord, Model } from '../../../src/model/types.ts'
import { InputError } from '../readInput.ts'
import { drawInput } from './contract.ts'

type Draft = {
  proposal: string
  questions?: string[]
  blocks: { id: string; name: string; type: string; source?: string; notes?: string; docsUrl?: string; schemaUrl?: string }[]
  connections: { from: string; to: string; source?: string; label?: string; interaction?: string }[]
}

const ajv = new Ajv2020()
const validate = ajv.compile<Draft>(drawInput)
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

// Place each layer after its predecessors. Break cycles in input order so every pass makes progress.
function arrange(model: Model, top: number) {
  const remaining = new Set(model.nodes.map(node => node.id))
  let x = 0
  while (remaining.size) {
    const blocked = new Set(model.edges.filter(edge => remaining.has(edge.from)).map(edge => edge.to))
    const layer = [...remaining].filter(id => !blocked.has(id))
    if (!layer.length) layer.push([...remaining][0]!)
    for (const [row, id] of layer.entries()) {
      model.layout[id] = { x, y: top + row * (DEFAULT_SIZE.h + 64), ...DEFAULT_SIZE }
      remaining.delete(id)
    }
    x += DEFAULT_SIZE.w + 140
  }
}

export function drawDiagram(args: unknown): Model {
  if (!validate(args)) throw new InputError('Invalid draft: ' + ajv.errorsText(validate.errors))
  const model = emptyModel()
  model.overview = { purpose: 'AI draft for human review — ' + args.proposal }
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
  const name = ['AI draft for human review', args.proposal, ...(args.questions ?? []).map(q => '• ' + q)].join('\n')
  const w = 480
  const h = noteHeight(noteLines(name, w))
  arrange(model, h + 48)
  model.nodes.push({ id: 'note:proposal', type: 'note', name, props: {}, evidence: evidence() })
  model.layout['note:proposal'] = { x: 0, y: 0, w, h }
  return model
}
