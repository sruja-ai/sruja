import { fieldsOf } from '../../src/io/directoryEntry.ts'
import type { drawingAgent } from './drawingAgent.ts'

// Adapters translate one request and one response. The host owns network
// access, reservations, input checks and execution of the pinned MCP tool.
export interface DrawingAdapter {
  provider: 'openai' | 'anthropic'
  endpoint: string
  authorize(headers: Headers, key: string): void
  body(skill: ReturnType<typeof drawingAgent>, model: string, input: string, tokens: number): object
  call(response: unknown): { name: unknown; arguments: unknown } | undefined
}

const responses: DrawingAdapter = {
  provider: 'openai',
  endpoint: 'https://api.openai.com/v1/responses',
  authorize(headers, key) {
    headers.set('Authorization', 'Bearer ' + key)
  },
  body({ instructions, tool }, model, input, tokens) {
    return {
      model, max_output_tokens: tokens, store: false, instructions, input,
      tools: [{ type: 'function', ...tool, strict: true }],
      // Allow declining an unrelated request.
      reasoning: { effort: 'low' }, tool_choice: 'auto', parallel_tool_calls: false,
    }
  },
  call(response) {
    const { status, output, error } = fieldsOf(response)
    if (status !== 'completed' || error || !Array.isArray(output)) return
    const calls = output.filter(item => fieldsOf(item).type !== 'reasoning')
    if (calls.length !== 1) return
    const fn = fieldsOf(calls[0])
    if (fn.type !== 'function_call' || fn.status !== 'completed') return
    return { name: fn.name, arguments: fn.arguments }
  },
}

// Only the deployment can select a registered adapter. Never retry on another.
const adapters = new Map<string, DrawingAdapter>([['responses', responses]])

export function drawingAdapter(name = 'responses') {
  return adapters.get(name)
}
