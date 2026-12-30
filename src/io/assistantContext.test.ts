import { expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { assistantContext } from './assistantContext.ts'

const model: Model = {
  version: 1, layout: {}, dismissed: [], packs: [],
  nodes: [
    { id: 'private-id', type: 'queue', name: 'Jobs', props: { key: 'secret' }, notes: 'secret', parent: 'private-group',
      about: { docs: 'https://docs.example.com/jobs', owner: 'secret' },
      externalLinks: [{ label: 'Private ticket', url: 'https://secret.example.com' }] },
    { id: 'worker', type: 'job', name: 'Worker', props: {},
      externalLinks: [{ label: 'Database schema', url: 'https://docs.example.com/db' }] },
    { id: 'api', type: 'service', name: 'API', props: {}, about: { docs: 'https://docs.example.com/api' } },
    { id: 'private-group', type: 'group', name: 'Internal', props: {} },
    { id: 'n', type: 'note', name: 'Unrelated notes', props: {} },
  ],
  edges: [
    { id: 'secret', from: 'private-id', to: 'worker', label: 'secret', props: { interaction: 'takes', protocol: 'secret' } },
    { id: 'send', from: 'api', to: 'private-id', props: { call: 'async' } },
  ],
}
const selection = ['worker', 'private-id', 'private-group', 'n']
const text = '1. "Jobs" ("queue")\n2. "Worker" ("job")\n1 → 2 (takes)'

it('does not fall back to the diagram or disclose endpoints for an edge alone', () => {
  const empty = { text: '', partial: false }
  expect(assistantContext(model, selection, 'none', true)).toEqual(empty)
  for (const ids of [[], ['missing'], ['secret'], ['n', 'private-group']]) {
    expect(assistantContext(model, ids, 'selection', true)).toEqual(empty)
  }
})

it('sends only numbered names, types and directed interactions in scope', () => {
  expect(assistantContext(model, selection, 'selection', false)).toEqual({ text, partial: false })
  expect(assistantContext(model, [], 'diagram', false)).toEqual({
    text: '1. "Jobs" ("queue")\n2. "Worker" ("job")\n3. "API" ("service")\n1 → 2 (takes)\n3 → 1 (sends)', partial: false,
  })
  expect(assistantContext(model, selection, 'selection', true)).toEqual({
    text: text + '\n1. Documentation: https://docs.example.com/jobs\n2. Database schema: https://docs.example.com/db', partial: false,
  })
})

it('quotes block names and never passes arbitrary interaction values through', () => {
  const nodes = [{ id: 'a', type: 'job', name: 'Line one\nLine two', props: {} }]
  const edges = [{ id: 'secret', from: 'a', to: 'a', props: { interaction: 'secret' } }]
  expect(assistantContext({ ...model, nodes, edges }, [], 'diagram', false)).toEqual({
    text: '1. "Line one\\nLine two" ("job")\n1 → 1 (call)', partial: false,
  })
})

it('drops rejected URLs whole and never reveals rejected data or arbitrary link labels', () => {
  const urls = [
    'https://host', 'http://docs.example.org', 'https://user:secret@example.com', 'https://@example.com',
    'https://docs.example.com/?token=secret', 'https://example.com/#secret', 'https://example.com/%3ftoken',
    'https://docs.localhost', 'https://localhost', 'https://docs.local.', 'https://docs.internal', 'https://docs.home.arpa',
    'https://127.1', 'https://[::1]', 'https://10.0.0.1', 'https://0x7f000001', 'https://docs.example.com:8443/',
    'https://example.com/hidden\ntext', 'https://docs.example.com/' + 'a'.repeat(512),
  ]
  const nodes = [{ id: 'db', name: 'Orders', type: 'database', props: {}, externalLinks: [
    ...urls.map(url => ({ label: 'Database schema', url })),
    { label: 'Documentation', url: 'https://docs.example.com/reference' },
  ] }]
  expect(assistantContext({ ...model, nodes }, [], 'diagram', true)).toEqual({
    text: '1. "Orders" ("database")\n1. Documentation: https://docs.example.com/reference', partial: true,
  })
})

it('limits preview size, omits edges to truncated blocks and keeps arrows ahead of optional URLs', () => {
  const nodes = Array.from({ length: 31 }, (_, n) => ({
    id: String(n), name: 'a '.repeat(61), type: 'service', props: {}, about: { docs: 'https://example.com/' + 'x'.repeat(450) },
  }))
  const edges = Array.from({ length: 51 }, (_, n) => ({ id: 'e' + n, from: '0', to: '1', props: {} }))
  edges.unshift({ id: 'excluded', from: '0', to: '30', props: {} })
  const preview = assistantContext({ ...model, nodes, edges }, [], 'diagram', true)
  expect(preview.partial).toBe(true)
  expect(preview.text.length).toBeLessThanOrEqual(12_000)
  expect(preview.text.match(/\("service"\)/g)).toHaveLength(30)
  expect(preview.text.match(/1 → 2 \(call\)/g)).toHaveLength(50)
  expect(preview.text).not.toContain('→ 31')
})

it('omits pasted links and fragment keys before shortening labels', () => {
  for (const name of ['https://example.com/#k=secret', 'Block #k=secret', 'x'.repeat(43), 'Orders '.repeat(25) + '#key']) {
    const nodes = [{ ...model.nodes[0]!, name }, model.nodes[1]!]
    expect(assistantContext({ ...model, nodes }, [], 'diagram', false)).toEqual({ text: '1. "Worker" ("job")', partial: true })
  }
})
