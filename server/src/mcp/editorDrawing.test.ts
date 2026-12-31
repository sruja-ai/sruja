import { expect, it } from 'vitest'
import { drawingAgent, drawingResult, revisionMessage } from '../drawingAgent.ts'
import { drawingAdapter } from '../drawingAdapters.ts'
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
  const call = (args: string, content?: string) => drawingResult(drawingAdapter('responses')!.call({ status: 'completed', output: [
    { type: 'reasoning' },
    ...(content ? [{ type: 'message', content }] : []),
    { type: 'function_call', name: 'draw_diagram', status: 'completed', arguments: args },
  ] }), 'unused', 'Draw our checkout', false)
  expect(call(JSON.stringify(graph))).toBeUndefined()
  const preview = JSON.parse(call(JSON.stringify(scoped))!)
  expect(preview).toMatchObject({ ...graph, checks: [{ blockType: 'service', outgoing: 'sends', suggestion: expect.any(String) }] })
  const check = { blockType: 'service', question: 'Duplicate?', why: 'Retry', suggestion: 'Replay twice.' }
  const withFilters = { ...scoped, checks: [{ ...check, incoming: null, outgoing: 'sends' }] }
  expect(JSON.parse(call(JSON.stringify(withFilters))!).checks).toEqual([{ ...check, outgoing: 'sends' }])
  expect(preview).not.toHaveProperty('scope')
  expect(preview).not.toHaveProperty('subject')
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

it('requires one connected drawing and keeps valid risk checks on the first turn', () => {
  const draw = (args: unknown) => request('tools/call', { name: 'draw_diagram', arguments: args })
  const isolated = [{ id: 'a', name: 'Mobile', type: 'client' }, { id: 'b', name: 'Gateway', type: 'service' }]
  const separate = { ...graph, blocks: [...graph.blocks, ...isolated],
    connections: [...graph.connections, { from: 'a', to: 'b', interaction: 'call' }] }
  expect(draw(separate)).toHaveProperty('error')
  expect(draw({ ...graph, blocks: [graph.blocks[0]], connections: [] })).toHaveProperty('error')
  expect(draw({ ...graph, connections: [{ from: 'api', to: 'q' }] })).toHaveProperty('error')
  const check = { blockType: 'queue', incoming: 'sends', question: 'Can messages expire?',
    why: 'A delayed worker could miss a receipt.', suggestion: 'Pause the worker and inspect retention.' }
  const joined = { ...separate, connections: [...separate.connections, { from: 'b', to: 'api', label: 'Checkout' }], checks: [check] }
  expect(draw(joined)).toMatchObject({ result: { structuredContent: joined } })
  expect(draw({ ...graph, checks: [{ ...check, blockType: 'database' }] })).toMatchObject({
    result: { structuredContent: { checks: [{ blockType: 'service', outgoing: 'sends' }] } },
  })
})

it('keeps revision IDs, direction, labels, assumptions and questions without nested JSON', () => {
  const draft = { ...graph, questions: ['Which worker?'], connections: [
    ...graph.connections, { from: 'q', to: 'api', label: 'Retry "orders"' },
  ] }
  const input = revisionMessage('Add a worker', draft)
  const { question, context } = JSON.parse(input)
  expect(question).toBe('Add a worker')
  expect(context.blocks).toEqual([['api', 'service', 'Orders'], ['q', 'queue', 'Receipts']])
  expect(context.connections).toEqual([['api', 'q', 'sends', null], ['q', 'api', null, 'Retry "orders"']])
  expect(context.proposal).toBe(graph.proposal)
  expect(context.questions).toEqual(draft.questions)
  expect(input.length).toBeLessThan(JSON.stringify({ question, context: JSON.stringify(draft) }).length)
})
