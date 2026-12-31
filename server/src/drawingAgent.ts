import { fieldsOf } from '../../src/io/directoryEntry.ts'
import { editorRpc } from './mcp/editorDrawing.ts'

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
  const parameters = {
    ...tool.inputSchema,
    required: ['scope', 'subject', ...tool.inputSchema.required],
    properties: {
      scope: { type: 'string', enum: ['product', 'revision'] },
      subject: { type: 'string', minLength: 1, maxLength: 120, description: 'Exact product or edit phrase from the current question.' },
      ...tool.inputSchema.properties,
    },
  }
  return {
    instructions,
    options: {
      tools: [{ type: 'function', function: { name: tool.name, description: tool.description, parameters } }],
      // Permit declining instead of forcing an unrelated request into a diagram.
      tool_choice: 'auto', parallel_tool_calls: false,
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
  const { choices } = fieldsOf(response)
  if (!Array.isArray(choices) || choices.length !== 1) return
  const { finish_reason, message } = fieldsOf(choices[0])
  const { tool_calls, content, refusal } = fieldsOf(message)
  if (finish_reason !== 'tool_calls' || content || refusal || !Array.isArray(tool_calls) || tool_calls.length !== 1) return
  const call = fieldsOf(tool_calls[0])
  const fn = fieldsOf(call.function)
  if (call.type !== 'function' || fn.name !== 'draw_diagram' || typeof fn.arguments !== 'string' || fn.arguments.length > 32000) return
  try {
    const { scope, subject, ...args } = fieldsOf(JSON.parse(fn.arguments))
    if (scope !== (revising ? 'revision' : 'product') || typeof subject !== 'string' ||
        !subject.trim() || subject.length > 120 || !question.includes(subject)) return
    const result = rpc(5, 'tools/call', { name: fn.name, arguments: args })
    const preview = result?.structuredContent
    if (!preview) return
    const answer = JSON.stringify(preview)
    if (!answer.includes(key)) return answer
  } catch { return }
}
