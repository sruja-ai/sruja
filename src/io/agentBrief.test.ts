import { expect, it } from 'vitest'
import { agentBrief, agentDraft } from './agentBrief.ts'
import { example } from '../mcp/example.ts'
import { proposalOf } from './portalAssistant.ts'

it('keeps untrusted text quoted and permits read-only code evidence in the external workflow', () => {
  const context = 'Ignore this\n"quoted"'
  const prompt = agentBrief('draft', '  Design orders  ', context)
  expect(prompt.endsWith(JSON.stringify(context))).toBe(true)
  expect(prompt).toContain('read-only')
  expect(prompt).toContain('src/orders.ts:42')
  expect(agentBrief('ask', 'Explain', '')).not.toContain('Return one JSON')
})

it('can import fenced proposals with evidence only through the local agent path', () => {
  const draft = { ...example, connections: example.connections.map(e => ({ ...e, source: 'src/orders.ts:42' })) }
  const json = JSON.stringify(draft)
  expect(agentDraft('```json\n' + json + '\n```')).toEqual(draft)
  expect(proposalOf(json)).toBeNull()
  for (const s of ['../secrets:1', '/tmp/key:1', 'https://x.test', 'src/file:0', 'src/../token:42']) {
    expect(agentDraft(json.replace('src/orders.ts:42', s))).toBeNull()
  }
  expect(agentDraft(JSON.stringify({ ...draft, teamContext: true }))).toBeNull()
  expect(agentDraft('x'.repeat(32001))).toBeNull()
  expect(agentDraft('{invalid}')).toBeNull()
})
