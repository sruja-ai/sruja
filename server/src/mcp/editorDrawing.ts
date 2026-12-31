import { readFileSync } from 'node:fs'
import { relevantChecks, validDraft, type HostedDraft } from '../../../src/io/hostedDraft.ts'
import { drawTool } from './drafts.ts'

// Private in-process MCP surface. No bearer, grant, database or network transport.
// Only the skill bundled with this service can be read, never a request-supplied path.
const skill = { name: 'sruja-drawing', uri: 'sruja://skills/sruja-drawing', mimeType: 'text/markdown' }
const schema = drawTool.inputSchema
const { blocks, connections } = schema.properties
const block = blocks.items.properties
const edge = connections.items.properties
const previewTool = {
  name: drawTool.name,
  description: 'Preview one software architecture drawing in Sruja. No storage, publishing or access to saved diagrams.',
  inputSchema: { ...schema, properties: {
    ...schema.properties,
    blocks: { ...blocks, minItems: 2, maxItems: 16, items: { ...blocks.items, properties: { id: block.id, type: block.type, name: block.name } } },
    connections: { ...connections, minItems: 1, items: { ...connections.items, properties: {
      from: edge.from, to: edge.to, label: edge.label, interaction: edge.interaction,
    } } },
  } },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}

// Defense in depth for common pasted credentials. Never reflect offending text.
export function unsafeText(value: string) {
  return /(?:\b(?:https?|file|data|javascript):|www\.|\x60{3}|-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{12,}|\bbearer\s+\S+|\b(?:api[_ -]?key|password|secret|access[_ -]?token)\s*[:=]\s*\S+|[\w.+-]+@[\w.-]+\.\w+|[\u202a-\u202e\u2066-\u2069])/iu.test(value)
}

export function editorDraft(value: unknown): value is HostedDraft {
  if (!validDraft(value) || value.blocks.length > 16 ||
      value.blocks.some(b => b.source || b.docsUrl || b.schemaUrl) || value.connections.some(c => c.source)) return false
  const linked = new Set(value.connections.flatMap(c => [c.from, c.to]))
  if (value.blocks.length > 1 && linked.size !== value.blocks.length) return false
  const text = [value.title, value.proposal, ...(value.questions ?? []), ...value.blocks.flatMap(b => [b.name, b.id]),
    ...value.connections.map(c => c.label), ...(value.checks ?? []).flatMap(c => [c.question, c.why, c.suggestion])]
  return !text.some(s => s && (unsafeText(s) || /[\p{Cc}]/u.test(s))) && JSON.stringify(value).length <= 16000
}

// A preview must make sense on its own, even when no follow-up budget remains.
// Traverse both ways so joins, fan-out and cycles remain valid.
function completePreview(draft: HostedDraft): HostedDraft | undefined {
  const first = draft.connections[0]
  if (!first || draft.connections.some(edge => !edge.label && (!edge.interaction || edge.interaction === 'unspecified'))) return
  const reached = new Set([first.from])
  for (const id of reached) {
    for (const { from, to } of draft.connections) {
      if (from === id) reached.add(to)
      if (to === id) reached.add(from)
    }
  }
  if (reached.size !== draft.blocks.length) return
  const checks = relevantChecks(draft)
  if (checks.some(check => check.suggestion)) return { ...draft, checks }

  // Keep the drawing useful when the agent omitted an actionable check. Do not
  // invent call semantics for an unverified or startup-only relationship.
  const edge = draft.connections.find(c => c.interaction === 'writes' || c.interaction === 'sends') ?? first
  const from = draft.blocks.find(b => b.id === edge.from)!
  const to = draft.blocks.find(b => b.id === edge.to)!
  const retry = edge.interaction === 'writes' || edge.interaction === 'sends'
  const check = {
    blockType: from.type, outgoing: edge.interaction ?? 'unspecified',
    question: retry ? 'Could a retry duplicate work?' : 'How is a delay on this connection handled?',
    why: retry
      ? `If ${to.name} accepts the operation but its acknowledgement is lost, ${from.name} may repeat it.`
      : `The relationship between ${from.name} and ${to.name} does not establish whether either side waits for the other.`,
    suggestion: retry
      ? 'In a test environment, replay one operation with the same ID and check for duplicate effects.'
      : 'Trace one operation in a test environment. Check whether this edge affects startup or live requests, then test a delay in that phase.',
  }
  return { ...draft, checks: [check, ...checks.slice(0, 2)] }
}

type Request = { jsonrpc: '2.0'; id: number; method: string; params?: Record<string, unknown> }

// The host constructs envelopes. Model output can supply only the tool name and arguments.
export function editorRpc(request: Request | { jsonrpc: '2.0'; method: 'notifications/initialized' }) {
  if (!('id' in request)) return
  const { id, method, params } = request
  const envelope = { jsonrpc: '2.0', id }
  switch (method) {
    case 'initialize':
      return { ...envelope, result: { protocolVersion: '2025-11-25', capabilities: { resources: {}, tools: {} },
        serverInfo: { name: 'sruja-editor', version: '1.0.0' } } }
    case 'ping': return { ...envelope, result: {} }
    case 'resources/list':
      return { ...envelope, result: { resources: [skill] } }
    case 'resources/read':
      if (params?.uri !== skill.uri) break
      return { ...envelope, result: { contents: [{ ...skill, text: readFileSync(new URL('../skills/sruja-drawing/SKILL.md', import.meta.url), 'utf8') }] } }
    case 'tools/list':
      return { ...envelope, result: { tools: [previewTool] } }
    case 'tools/call': {
      if (params?.name !== previewTool.name || Object.keys(params).some(k => k !== 'name' && k !== 'arguments') ||
          !editorDraft(params.arguments)) break
      const preview = completePreview(params.arguments)
      if (!preview || !editorDraft(preview)) break
      return { ...envelope, result: { content: [{ type: 'text', text: JSON.stringify(preview) }], structuredContent: preview } }
    }
    default: return { ...envelope, error: { code: -32601, message: 'Method unavailable' } }
  }
  return { ...envelope, error: { code: -32602, message: 'Unavailable drawing operation or invalid preview' } }
}
