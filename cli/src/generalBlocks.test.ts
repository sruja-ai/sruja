import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { allowedRoots } from './mcp/paths.ts'
import { callTool } from './mcp/tools.ts'
import { nodeRegistry } from './packs.ts'
import { runCli } from './run.ts'

it('reports the same General policy and connection questions in the CLI and MCP', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sruja-general-'))
  try {
    const file = join(await realpath(dir), 'contracts.json')
    await writeFile(file, JSON.stringify({
      version: 1,
      nodes: [{ id: 'agreement', name: 'Agreement', type: 'contract' }, { id: 'other', name: 'Other', type: 'general-concept' }],
      edges: [{ id: 'call', from: 'agreement', to: 'other' }],
      blocks: [{ type: 'contract', label: 'Contract', extends: 'general-concept', colour: '#64748B', category: 'Custom blocks' }],
      policies: [{
        schemaVersion: 1, id: 'our-terms', name: 'Our terms', version: '1.0.0', maintainer: 'Platform', description: 'Contract terms.',
        rules: [{ id: 'confirm-term', severity: 'warn', appliesTo: ['general-concept'], question: 'Who confirms this term?', why: 'The term changes at renewal.' }],
      }],
    }))
    const out: string[] = []
    expect(await runCli(['check', '--json', file], { out: (line) => out.push(line), err: (line) => { throw new Error(line) } })).toBe(0)
    const [review] = JSON.parse(out.join('\n'))
    expect(review.questions).toMatchObject([
      { ruleId: 'core-no-timeout', targets: ['call'] },
      { ruleId: 'our-terms/confirm-term', targets: ['agreement', 'other'] },
    ])
    const mcp = await callTool('review_open', { path: file }, { roots: await allowedRoots([dir]), registry: nodeRegistry() })
    expect(mcp.isError).toBeUndefined()
    expect(mcp.structuredContent).toMatchObject(review)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
