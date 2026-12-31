import { expect, it } from 'vitest'
import { drawingAgent, drawingResult } from '../drawingAgent.ts'
import { editorRpc } from './editorDrawing.ts'

const request = (method: string, params?: Record<string, unknown>) => editorRpc({ jsonrpc: '2.0', id: 1, method, params })
const graph = {
  title: 'Checkout', proposal: 'Check retries before adding a second worker.',
  blocks: [{ id: 'api', type: 'service', name: 'Orders' }, { id: 'q', type: 'queue', name: 'Receipts' }],
  connections: [{ from: 'api', to: 'q', interaction: 'sends' }],
}

it('discovers only the pinned skill and a preview-only drawing tool', () => {
  expect(drawingAgent().instructions).toContain('DECLINE')
  expect(request('resources/read', { uri: 'file:///missing' })).toHaveProperty('error')
  expect(request('resources/list')).toMatchObject({ result: { resources: [{ name: 'sruja-drawing' }] } })
  expect(request('tools/list')).toMatchObject({ result: { tools: [{ name: 'draw_diagram', annotations: { readOnlyHint: true } }] } })
  expect(request('tools/call', { name: 'draw_diagram', arguments: graph })).toMatchObject({ result: { structuredContent: graph } })
  for (const name of ['read_diagram', 'architecture_context', 'propose_change', 'project_context', 'open_editor']) {
    expect(request('tools/call', { name, arguments: graph })).toHaveProperty('error')
  }
  expect(request('tools/call', { name: 'draw_diagram', arguments: graph, endpoint: 'other' })).toHaveProperty('error')
})

it('rejects mixed content, broken graphs, overlong payloads and private fields at the tool boundary', () => {
  const scoped = { scope: 'product', subject: 'checkout', ...graph }
  const call = (args: string, content?: string) => drawingResult({ choices: [{ finish_reason: 'tool_calls', message: {
    content, tool_calls: [{ type: 'function', function: { name: 'draw_diagram', arguments: args } }],
  } }] }, 'unused', 'Draw our checkout', false)
  expect(call(JSON.stringify(graph))).toBeUndefined()
  expect(call(JSON.stringify(scoped))).toBe(JSON.stringify(graph))
  expect(call(JSON.stringify(scoped), 'Here is unrelated text')).toBeUndefined()
  expect(call('{')).toBeUndefined()
  expect(call(' '.repeat(32000) + JSON.stringify(scoped))).toBeUndefined()
  for (const patch of [
    { title: 'unused' }, { connections: [] }, { title: 'Bad\nlabel' }, { title: 'x'.repeat(81) },
    { blocks: Array.from({ length: 17 }, (_, i) => ({ id: 'a' + i, name: 'Service', type: 'service' })) },
    { checks: [{ question: 'Why?', why: 'Read https://example.org', blockType: 'queue' }] },
    { connections: [{ ...graph.connections[0], source: 'private' }] },
  ]) expect(call(JSON.stringify({ ...scoped, ...patch }))).toBeUndefined()
})
