// The hosted connector accepts a small graph, never a saved model, permissions or confirmations.
// This wire format is checked before storage and again when the owner opens the draft.
const kinds = ['user', 'client', 'softwareSystem', 'service', 'apiGateway', 'loadBalancer', 'database', 'cache', 'queue', 'job', 'externalSystem', 'identityProvider', 'fileStore', 'eventLog', 'searchIndex', 'cdn']
const interactions = ['call', 'sends', 'takes', 'reads', 'writes', 'read-write', 'stream', 'uses', 'depends', 'implements', 'unspecified']
const words = (maxLength: number) => ({ type: 'string', pattern: '\\S', maxLength })
const id = { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }
const object = <T extends Record<string, unknown>>(properties: T, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false })
const reference = { ...words(512), pattern: '^https://', description: 'Existing HTTPS reference only. No credentials, query parameters or private access links. Never invent a URL.' }
const source = { ...words(200), description: 'Sanitized code location or diagram reference. Omit for proposed ideas.' }
export type DraftCheck = {
  blockType: string
  incoming?: string
  outgoing?: string
  question: string
  why: string
  suggestion?: string
}

export const messageFlow = 'Follow message flow. For sends, from is the producer and to is the queue. For takes, from is the queue and to is the consumer, even when the consumer polls. Example: queue → worker means the worker takes messages from the queue.'
const interaction = { type: 'string', enum: interactions }
export const draftChecks = {
  type: 'array', maxItems: 3,
  description: 'Optional design-specific advisory checks. Ask only where the design creates a concrete risk. Scope to a block type and optionally an incoming or outgoing interaction. Both filters must match when both are supplied. Explain the risk and how to investigate. Avoid generic checklists, duplicates and made-up thresholds.',
  items: object({
    blockType: { type: 'string', enum: kinds }, incoming: interaction, outgoing: interaction,
    question: words(180), why: words(300), suggestion: words(240),
  }, ['blockType', 'question', 'why']),
}

export const hostedInput = object({
  checks: draftChecks,
  title: words(80), proposal: words(400),
  questions: { type: 'array', maxItems: 5, items: words(180) },
  blocks: { type: 'array', minItems: 1, maxItems: 40, items: object({
    id, name: words(80), type: { type: 'string', enum: kinds }, source, docsUrl: reference, schemaUrl: reference,
  }, ['id', 'name', 'type']) },
  connections: { type: 'array', description: messageFlow, maxItems: 80, items: object({
    from: id, to: id, label: words(80), interaction, source,
  }, ['from', 'to']) },
}, ['title', 'proposal', 'blocks', 'connections'])

export type HostedDraft = {
  title: string
  proposal: string
  questions?: string[]
  checks?: DraftCheck[]
  blocks: { id: string; type: string; name: string; source?: string; docsUrl?: string; schemaUrl?: string }[]
  connections: { from: string; to: string; label?: string; interaction?: string; source?: string }[]
}

export function matchingBlocks({ blocks, connections }: Omit<HostedDraft, 'title'>, { blockType, incoming, outgoing }: DraftCheck) {
  return blocks.filter(block => block.type === blockType
    && (!incoming || connections.some(edge => edge.to === block.id && (edge.interaction ?? 'unspecified') === incoming))
    && (!outgoing || connections.some(edge => edge.from === block.id && (edge.interaction ?? 'unspecified') === outgoing)))
}

// Do not seed a new review with unrelated or repeated questions.
export function relevantChecks(draft: Omit<HostedDraft, 'title'>): DraftCheck[] {
  const seen = new Set<string>()
  return (draft.checks ?? []).filter(check => {
    const key = check.question.trim().toLowerCase()
    if (seen.has(key) || !matchingBlocks(draft, check).length) return false
    seen.add(key)
    return true
  })
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key))
}

const validId = new RegExp(id.pattern)
const text = (value: unknown, max: number) => typeof value === 'string' && !!value.trim() && !/\p{Cs}/u.test(value) && [...value].length <= max
const optional = (value: unknown, max: number) => value === undefined || text(value, max)

// References are displayed as text and saved with the diagram, never fetched by the connector.
function validReference(value: unknown) {
  if (value === undefined) return true
  if (typeof value !== 'string' || !text(value, 512) || !/^https:\/\/[^/?#@]+(?:\/[^?#]*)?$/.test(value)
      || /[\\\s\p{Cc}\p{Cf}]/u.test(value)) return false
  return URL.canParse(value)
}

export function validDraft(value: unknown): value is HostedDraft {
  if (!fields(value, Object.keys(hostedInput.properties)) || !text(value.title, 80) || !text(value.proposal, 400)) return false
  const { questions, blocks, connections, checks } = value
  if (checks !== undefined && (!Array.isArray(checks) || checks.length > draftChecks.maxItems || !checks.every(check =>
    fields(check, Object.keys(draftChecks.items.properties)) && typeof check.blockType === 'string' && kinds.includes(check.blockType)
    && [check.incoming, check.outgoing].every(v => v === undefined || (typeof v === 'string' && interactions.includes(v)))
    && text(check.question, 180) && text(check.why, 300) && optional(check.suggestion, 240)))) return false
  if (questions !== undefined && (!Array.isArray(questions) || questions.length > 5 || !questions.every(q => text(q, 180)))) return false
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > 40 || !Array.isArray(connections) || connections.length > 80) return false
  const ids = new Set<string>()
  for (const block of blocks) {
    if (!fields(block, ['id', 'name', 'type', 'source', 'docsUrl', 'schemaUrl']) || typeof block.id !== 'string' || !validId.test(block.id)
      || Object.hasOwn(Object.prototype, block.id) || ids.has(block.id) || typeof block.type !== 'string' || !kinds.includes(block.type)
      || !validReference(block.docsUrl) || !validReference(block.schemaUrl)
      || !text(block.name, 80) || !optional(block.source, 200)) return false
    ids.add(block.id)
  }
  return connections.every(edge => fields(edge, ['from', 'to', 'label', 'interaction', 'source'])
    && typeof edge.from === 'string' && ids.has(edge.from) && typeof edge.to === 'string' && ids.has(edge.to) && edge.from !== edge.to
    && optional(edge.label, 80) && optional(edge.source, 200)
    && (edge.interaction === undefined || (typeof edge.interaction === 'string' && interactions.includes(edge.interaction))))
}

// Changes name only visible endpoints. The service binds the actual base, and the
// browser converts the selected edits to the editor's existing review format.
export const changeInput = object({
  baseRevision: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' },
  title: words(80), proposal: words(400),
  sources: { type: 'array', maxItems: 5, items: source },
  questions: { type: 'array', maxItems: 5, items: words(180) },
  addBlocks: { type: 'array', maxItems: 20, items: object({ id, name: words(80), type: { type: 'string', enum: kinds } }, ['id', 'name', 'type']) },
  addConnections: { type: 'array', description: messageFlow, maxItems: 40, items: object({
    id, from: words(200), to: words(200), label: words(80), interaction,
  }, ['id', 'from', 'to', 'interaction']) },
  removeConnections: { type: 'array', maxItems: 20, items: words(200) },
}, ['baseRevision', 'title', 'proposal', 'addBlocks', 'addConnections', 'removeConnections'])

export type HostedChange = {
  baseRevision: string
  title: string
  proposal: string
  sources?: string[]
  questions?: string[]
  addBlocks: { id: string; name: string; type: string }[]
  addConnections: { id: string; from: string; to: string; label?: string; interaction: string }[]
  removeConnections: string[]
}

export function validChange(input: unknown): input is HostedChange {
  if (!fields(input, Object.keys(changeInput.properties))) return false
  const { baseRevision, title, proposal, sources, questions, addBlocks, addConnections, removeConnections } = input
  const added = (v: unknown) => typeof v === 'string' && validId.test(v) && !Object.hasOwn(Object.prototype, v)
  const list = (v: unknown, max: number, length: number) => Array.isArray(v) && v.length <= max && v.every(item => text(item, length))
  return typeof baseRevision === 'string' && /^[\w-]{43}$/.test(baseRevision) && text(title, 80) && text(proposal, 400)
    && (sources === undefined || list(sources, 5, 200)) && (questions === undefined || list(questions, 5, 180))
    && Array.isArray(addBlocks) && addBlocks.length <= 20 && addBlocks.every(b =>
      fields(b, ['id', 'name', 'type']) && added(b.id) && text(b.name, 80) && typeof b.type === 'string' && kinds.includes(b.type))
    && Array.isArray(addConnections) && addConnections.length <= 40 && addConnections.every(e =>
      fields(e, ['id', 'from', 'to', 'label', 'interaction']) && added(e.id) && text(e.from, 200) && text(e.to, 200)
      && e.from !== e.to && optional(e.label, 80) && typeof e.interaction === 'string' && interactions.includes(e.interaction))
    && Array.isArray(removeConnections) && list(removeConnections, 20, 200)
    && addBlocks.length + addConnections.length + removeConnections.length > 0
}
