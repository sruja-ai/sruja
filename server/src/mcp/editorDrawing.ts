import { readFileSync } from 'node:fs'
import { validDraft, type HostedDraft } from '../../../src/io/hostedDraft.ts'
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
    blocks: { ...blocks, maxItems: 16, items: { ...blocks.items, properties: { id: block.id, type: block.type, name: block.name } } },
    connections: { ...connections, items: { ...connections.items, properties: {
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
      return { ...envelope, result: { content: [{ type: 'text', text: JSON.stringify(params.arguments) }], structuredContent: params.arguments } }
    }
    default: return { ...envelope, error: { code: -32601, message: 'Method unavailable' } }
  }
  return { ...envelope, error: { code: -32602, message: 'Unavailable drawing operation or invalid preview' } }
}
