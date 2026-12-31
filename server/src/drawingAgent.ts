import { fieldsOf } from '../../src/io/directoryEntry.ts'
import type { HostedDraft } from '../../src/io/hostedDraft.ts'
import { editorRpc } from './mcp/editorDrawing.ts'

// Encode the graph once. Declare column order once per revision instead of
// repeating the same property names on every node and edge.
export function revisionMessage(question: string, { title, proposal, questions, blocks, connections }: HostedDraft) {
  return JSON.stringify({ question, context: {
    title, proposal, questions,
    blockFields: ['id', 'type', 'name'],
    blocks: blocks.map(b => [b.id, b.type, b.name]),
    connectionFields: ['from', 'to', 'interaction', 'label'],
    connections: connections.map(c => [c.from, c.to, c.interaction ?? null, c.label ?? null]),
  } })
}

function rpc(id: number, method: string, params?: Record<string, unknown>) {
  const response = editorRpc({ jsonrpc: '2.0', id, method, params })
  return response && 'result' in response ? response.result : undefined
}

function discover() {
  const service = rpc(1, 'initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'sruja-chat', version: '1.0.0' },
  })
  if (!service?.capabilities?.tools || !service.capabilities.resources) throw new Error('Drawing unavailable')
  editorRpc({ jsonrpc: '2.0', method: 'notifications/initialized' })
  const skill = rpc(2, 'resources/list')?.resources?.find(item => item.name === 'sruja-drawing')
  const instructions = skill && rpc(3, 'resources/read', { uri: skill.uri })?.contents?.[0]?.text
  const tool = rpc(4, 'tools/list')?.tools?.find(item => item.name === 'draw_diagram')
  if (!instructions?.includes('name: sruja-drawing') || !tool) throw new Error('Drawing unavailable')
  // Routing fields belong to this adapter only. Never include them in the diagram or a later turn.
  // The strict wire format requires every property. Model optional interaction
  // filters explicitly as nullable and omit null filters before calling MCP.
  const { connections, checks } = tool.inputSchema.properties
  const filters = checks.items.properties
  const nullable = (filter: typeof filters.incoming) => ({ anyOf: [filter, { type: 'null' }] })
  const parameters = {
    ...tool.inputSchema,
    required: ['scope', 'subject', ...Object.keys(tool.inputSchema.properties)],
    properties: {
      scope: { type: 'string', enum: ['product', 'revision'] },
      subject: { type: 'string', minLength: 1, maxLength: 120, description: 'Exact product or edit phrase from the current question.' },
      ...tool.inputSchema.properties,
      connections: { ...connections, items: {
        ...connections.items, required: Object.keys(connections.items.properties),
      } },
      checks: { ...checks, minItems: 1, maxItems: 2, items: {
        ...checks.items, required: Object.keys(filters),
        properties: { ...filters, incoming: nullable(filters.incoming), outgoing: nullable(filters.outgoing) },
      } },
    },
  }
  return {
    instructions,
    options: {
      tools: [{ type: 'function', name: tool.name, description: tool.description, parameters, strict: true }],
      // Permit declining instead of forcing an unrelated request into a diagram.
      reasoning: { effort: 'low' }, tool_choice: 'auto', parallel_tool_calls: false,
    },
  }
}

let cached: ReturnType<typeof discover> | undefined
export function drawingAgent() {
  return cached ??= discover()
}

// One provider response, one MCP operation. Never forward model prose, call IDs,
// refusals or raw tool errors. No retries, tool loops or model-selected destinations.
export function drawingResult(response: unknown, key: string, question: string, revising: boolean) {
  const { status, output, error } = fieldsOf(response)
  if (status !== 'completed' || error || !Array.isArray(output)) return
  // Reasoning items are opaque. Never execute a second tool or accept mixed prose.
  const calls = output.filter(item => fieldsOf(item).type !== 'reasoning')
  if (calls.length !== 1) return
  const fn = fieldsOf(calls[0])
  if (fn.type !== 'function_call' || fn.status !== 'completed' || fn.name !== 'draw_diagram' ||
      typeof fn.arguments !== 'string' || fn.arguments.length > 32000) return
  try {
    const { scope, subject, ...args } = fieldsOf(JSON.parse(fn.arguments))
    if (scope !== (revising ? 'revision' : 'product') || typeof subject !== 'string' ||
        !subject.trim() || subject.length > 120 || !question.includes(subject)) return
    if (Array.isArray(args.checks)) {
      for (const check of args.checks) {
        if (check?.incoming === null) delete check.incoming
        if (check?.outgoing === null) delete check.outgoing
      }
    }
    const result = rpc(5, 'tools/call', { name: fn.name, arguments: args })
    const preview = result?.structuredContent
    if (!preview) return
    const answer = JSON.stringify(preview)
    if (!answer.includes(key)) return answer
  } catch { return }
}
