// The hosted connector accepts a small graph, never a saved model, permissions or confirmations.
// This wire format is checked before storage and again when the owner opens the draft.
const kinds = ['user', 'client', 'softwareSystem', 'service', 'apiGateway', 'loadBalancer', 'database', 'cache', 'queue', 'job', 'externalSystem', 'identityProvider', 'fileStore', 'eventLog', 'searchIndex', 'cdn']
const interactions = ['call', 'sends', 'takes', 'reads', 'writes', 'read-write', 'stream', 'uses', 'depends', 'implements', 'unspecified']
const words = (maxLength: number) => ({ type: 'string', pattern: '\\S', maxLength })
const id = { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }
const object = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false })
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
  connections: { type: 'array', maxItems: 80, items: object({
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
