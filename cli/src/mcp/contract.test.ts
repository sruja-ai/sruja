import { Ajv2020 } from 'ajv/dist/2020.js'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { changeInput, hostedInput } from '../../../src/io/hostedDraft.ts'
import { nodeRegistry } from '../packs.ts'
import { allowedRoots } from './paths.ts'
import { handleMessage } from './server.ts'
import { TOOLS, TRUST } from './contract.ts'
import { boundedText, callTool } from './tools.ts'
import type { McpContext } from './tools.ts'

const path = 'source.json'
const source = {
  version: 1,
  nodes: [{ id: 'svc', name: 'Orders', type: 'service', props: { instances: 1 } }],
  edges: [],
}
const patch = { patchVersion: 1, operations: [{ op: 'update', target: 'block', id: 'svc', changes: { props: { instances: 2 } } }] }

describe('the contract a client discovers over MCP', () => {
  let dir: string
  let context: McpContext
  let baseRevision: string

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-contract-'))
    await writeFile(join(dir, path), JSON.stringify(source))
    await writeFile(join(dir, 'map.json'), JSON.stringify({
      schemaVersion: 'sruja.resource-mapping/1', id: 'local', name: 'Local', version: '1',
      resources: [{ resource: 'instance', block: 'service', fields: [
        { from: 'replicas', to: 'instances' }, { from: 'scaling', to: 'autoscaling' }, { from: 'token', to: 'stateless' },
      ] }],
    }))
    await writeFile(join(dir, 'inventory.json'), JSON.stringify({
      schemaVersion: 'sruja.resource-inventory/1', source: 'local', environment: 'prod', observedAt: '2026-12-24T08:00:00Z',
      resources: [{
        id: 'vm', type: 'instance', name: 'Orders', attributes: { replicas: 2, scaling: 'sometimes', token: 'hidden' }, sensitive: ['token', 'unmapped'],
      }],
    }))
    context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
    const opened = await callTool('review_open', { path }, context)
    baseRevision = JSON.parse(opened.content[0]!.text).revision
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('links a payment reroute to accepted base decisions on both routes and their enclosing group', async () => {
    const path = 'payments.json'
    const nodes = [
      { id: 'team', type: 'group', name: 'Payments', props: {} },
      ...['api', 'old', 'queue', 'other'].map(id => ({
        id, name: id, type: id === 'queue' ? 'queue' : 'service', props: {}, ...(id === 'queue' && { parent: 'team' }),
      })),
    ]
    const decisions = ['diagram', 'send', 'api', 'old', 'queue', 'team', 'other'].map(target => ({
      id: 'd-' + target, target, status: 'accepted', statement: 'Private decision text', link: 'https://example.org/private',
    }))
    decisions.push({ ...decisions[0]!, id: 'expired', status: 'superseded' })
    const original = JSON.stringify({ version: 1, nodes, edges: [{ id: 'send', from: 'api', to: 'old', props: {} }], decisions })
    await writeFile(join(dir, path), original)
    const opened = await callTool('review_open', { path }, context)
    const revision = JSON.parse(opened.content[0]!.text).revision
    const proposal = { version: 1, nodes, edges: [{ id: 'send', from: 'api', to: 'queue', props: {} }],
      decisions: [{ ...decisions[0]!, id: 'invented' }] }
    const result = await callTool('review_preview', { path, baseRevision: revision, proposal }, context)
    const text = result.content[0]!.text
    const data = JSON.parse(text)
    expect(data).toMatchObject({ revision, applied: false })
    expect(data.decisionContext).toEqual({
      references: ['diagram', 'send', 'api', 'old', 'queue', 'team'].map(target => ({ id: 'd-' + target, target })),
      omitted: 0,
    })
    expect(text).not.toMatch(/Private decision text|example.org|invented/)
    const valid = new Ajv2020().compile(TOOLS.find(tool => tool.name === 'review_preview')!.outputSchema)
    expect(valid(data)).toBe(true)
    expect(await readFile(join(dir, path), 'utf8')).toBe(original)
  })

  it('bounds decision references for a block patch and counts omitted matches', async () => {
    const path = 'many-decisions.json'
    const decisions = Array.from({ length: 23 }, (_, index) => ({
      id: 'd-' + index, target: 'svc', status: 'accepted', statement: 'Decision ' + index,
    }))
    await writeFile(join(dir, path), JSON.stringify({ ...source, decisions }))
    const opened = await callTool('review_open', { path }, context)
    const revision = JSON.parse(opened.content[0]!.text).revision
    const result = await callTool('review_preview', { path, baseRevision: revision, proposal: patch }, context)
    const data = JSON.parse(result.content[0]!.text)
    expect(data.decisionContext?.omitted).toBe(3)
    expect(data.decisionContext.references).toHaveLength(20)
  })

  it('explains queue-to-consumer arrows for local and hosted proposals', () => {
    const local = TOOLS.find(tool => tool.name === 'draw_diagram')!.inputSchema
    const direction = expect.stringMatching(/takes.*from is the queue and to is the consumer/)
    for (const schema of [local, hostedInput]) {
      expect(schema).toMatchObject({ properties: { connections: { description: direction } } })
    }
    expect(changeInput).toMatchObject({ properties: { addConnections: { description: direction } } })
  })

  it('puts no schema combination at the root of an input, which the Claude API refuses, and with it every tool of the server', () => {
    for (const { name, inputSchema } of TOOLS) {
      expect(['oneOf', 'anyOf', 'allOf'].filter((keyword) => keyword in inputSchema), name).toEqual([])
    }
  })

  it('advertises self-contained schemas for both proposal formats and every structured result', async () => {
    const ajv = new Ajv2020()
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
    const listed = await handleMessage(JSON.stringify(request), context)
    const tools: typeof TOOLS = JSON.parse(listed!).result.tools
    expect(tools).toHaveLength(7)
    for (const tool of tools) {
      const validInput = ajv.compile(tool.inputSchema)
      const validOutput = ajv.compile(tool.outputSchema)
      expect(validInput({})).toBe(false)
      expect(validOutput({})).toBe(false)
      const inputs = tool.name === 'review_preview'
        ? [source, patch].map((proposal) => ({ path, baseRevision, proposal }))
        : tool.name === 'draw_diagram' ? [{ proposal: 'Receive orders', blocks: [{ id: 'svc', type: 'service', name: 'Orders' }], connections: [] }]
        : tool.name === 'review_diff' ? [{ beforePath: path, afterPath: path }]
        : tool.name === 'resource_compare' ? [{ mappingPath: 'map.json', inventoryPath: 'inventory.json', diagramPath: path }]
        : tool.name === 'system_context' ? [{ path }, { path, links: 'all' }] : [{ path }]
      for (const args of inputs) {
        expect(validInput(args), JSON.stringify(validInput.errors)).toBe(true)
        const answer = await callTool(tool.name, args, context)
        expect(answer.isError).toBeUndefined()
        expect(answer.structuredContent).toEqual(JSON.parse(answer.content[0]!.text))
        expect(validOutput(answer.structuredContent), JSON.stringify(validOutput.errors)).toBe(true)
      }
      const refused = await callTool(tool.name, {}, context)
      expect(refused.isError).toBe(true)
      expect(validOutput(refused.structuredContent)).toBe(true)
    }
  })

  it('describes every kind of mapping problem, including a sensitive attribute no field maps', async () => {
    const tool = TOOLS.find(({ name }) => name === 'resource_compare')!
    const validOutput = new Ajv2020().compile(tool.outputSchema)
    const args = { mappingPath: 'map.json', inventoryPath: 'inventory.json', diagramPath: path }
    const { structuredContent } = await callTool('resource_compare', args, context)
    const problems = [
      { kind: 'sensitiveAttribute', resourceId: 'vm', attribute: 'token', property: 'stateless' },
      { kind: 'sensitiveAttribute', resourceId: 'vm', attribute: 'unmapped' },
      { kind: 'invalidAttribute', resourceId: 'vm', attribute: 'scaling', property: 'autoscaling' },
    ]
    expect(structuredContent).toMatchObject({ mappingProblems: problems })
    expect(validOutput(structuredContent), JSON.stringify(validOutput.errors)).toBe(true)
    const invalidWithoutProperty = { kind: 'invalidAttribute', resourceId: 'vm', attribute: 'scaling' }
    expect(validOutput({ ...structuredContent, mappingProblems: [invalidWithoutProperty] })).toBe(false)
  })

  it('rejects unsupported versions and incomplete operations in discovery and at runtime', async () => {
    const validate = new Ajv2020().compile(TOOLS.find(tool => tool.name === 'review_preview')!.inputSchema)
    for (const proposal of [
      { nodes: [] }, { version: 1, nodes: [] },
      { ...source, version: 99 }, { ...patch, patchVersion: 2 },
      { patchVersion: 1, operations: [{ op: 'update', target: 'block', id: 'svc' }] },
      { patchVersion: 1, operations: [{ op: 'add', target: 'connection', value: { id: 'edge' } }] },
    ]) {
      const args = { path, baseRevision, proposal }
      expect(validate(args)).toBe(false)
      expect((await callTool('review_preview', args, context)).isError).toBe(true)
    }
  })

  it('pinpoints invalid operations without echoing private inputs or accepting partial work', async () => {
    const valid = new Ajv2020().compile(TOOLS.find(tool => tool.name === 'review_preview')!.outputSchema)
    const secret = 'private/~' + 'x'.repeat(400)
    const update = { target: 'block', op: 'update', id: 'svc' }
    for (const [operation, suffix, expectedType] of [
      [null, '', 'object'],
      [{ ...update, target: secret }, '/target', 'string'],
      [{ ...update, changes: { name: 12 } }, '/changes/name', 'string'],
      [{ ...update, changes: { [secret]: secret } }, '/changes', 'object'],
      [{ ...update, changes: { props: [] } }, '/changes/props', 'object'],
      [{ ...update, changes: { id: secret } }, '/changes', 'object'],
      [{ ...update, id: secret, changes: {} }, '/id', 'string'],
      [{ op: 'add', target: 'connection', value: { id: 'a', from: 'svc' } }, '/value/to', 'string'],
    ] as const) {
      const proposal = { patchVersion: 1, operations: [...patch.operations, operation] }
      const result = await callTool('review_preview', { path, baseRevision, proposal }, context)
      const repair = { operationIndex: 1, pointer: '/proposal/operations/1' + suffix, expectedType, hint: expect.any(String) }
      expect(result.structuredContent).toMatchObject({ code: 'input_error', repair })
      expect(JSON.stringify(result)).not.toContain('private/~')
      expect(valid(result.structuredContent), JSON.stringify(valid.errors)).toBe(true)
      expect(valid({ ...result.structuredContent, repair: undefined })).toBe(false)
      expect(valid({ ...result.structuredContent, repair: { ...repair, hint: 'a'.repeat(201) } })).toBe(false)
    }
    expect((await callTool('review_open', { path }, context)).structuredContent.revision).toBe(baseRevision)
  })

  it('distinguishes missing block, missing connection, duplicate id, and missing property without echoing private ids or keys', async () => {
    const valid = new Ajv2020().compile(TOOLS.find(tool => tool.name === 'review_preview')!.outputSchema)
    const secretId = 'secret-id-xyz'
    const secretKey = 'secret-prop-key'
    const cases = [
      {
        operation: { op: 'update', target: 'block', id: secretId, changes: { name: 'Orders' } },
        suffix: '/id',
        expectedType: 'string',
        hintPart: 'Block id not found',
        leak: secretId,
      },
      {
        operation: { op: 'update', target: 'connection', id: secretId, changes: { label: 'calls' } },
        suffix: '/id',
        expectedType: 'string',
        hintPart: 'Connection id not found',
        leak: secretId,
      },
      {
        operation: { op: 'add', target: 'block', value: { id: 'svc', name: 'Dup', type: 'service' } },
        suffix: '/value/id',
        expectedType: 'string',
        hintPart: 'Id already exists',
        leak: '"svc"',
      },
      {
        operation: { op: 'update', target: 'block', id: 'svc', removeProps: [secretKey] },
        suffix: '/removeProps',
        expectedType: 'array',
        hintPart: 'Property is not set',
        leak: secretKey,
      },
    ]
    for (const item of cases) {
      const proposal = { patchVersion: 1, operations: [...patch.operations, item.operation] }
      const result = await callTool('review_preview', { path, baseRevision, proposal }, context)
      expect(result.structuredContent).toMatchObject({
        code: 'input_error',
        repair: {
          operationIndex: 1,
          pointer: `/proposal/operations/1${item.suffix}`,
          expectedType: item.expectedType,
          hint: expect.stringContaining(item.hintPart),
        },
      })
      expect(JSON.stringify(result)).not.toContain(item.leak)
      expect(JSON.stringify(result)).not.toContain('allowed file')
      expect(valid(result.structuredContent), JSON.stringify(valid.errors)).toBe(true)
    }
  })

  it('attributes invalid property values with schema hints and operationIndex instead of allowed-file guidance', async () => {
    const valid = new Ajv2020().compile(TOOLS.find(tool => tool.name === 'review_preview')!.outputSchema)
    const secretVal = 'secret-value-x'
    const cases = [
      {
        operation: { op: 'update', target: 'block', id: 'svc', changes: { props: { instances: secretVal } } },
        pointer: '/proposal/operations/1/changes/props/instances',
        expectedType: 'integer',
        hintPart: 'integer >= 1',
      },
      {
        operation: { op: 'add', target: 'block', value: { id: 'svc2', name: 'New', type: 'service', props: { stateless: secretVal } } },
        pointer: '/proposal/operations/1/value/props/stateless',
        expectedType: 'boolean',
        hintPart: 'boolean',
      },
      {
        operation: { op: 'add', target: 'connection', value: { id: 'e1', from: 'svc', to: 'svc', props: { retries: secretVal } } },
        pointer: '/proposal/operations/1/value/props/retries',
        expectedType: 'integer',
        hintPart: 'integer',
      },
    ]
    for (const item of cases) {
      const proposal = { patchVersion: 1, operations: [...patch.operations, item.operation] }
      const result = await callTool('review_preview', { path, baseRevision, proposal }, context)
      expect(result.structuredContent).toMatchObject({
        code: 'input_error',
        repair: {
          operationIndex: 1,
          pointer: item.pointer,
          expectedType: item.expectedType,
          hint: expect.stringContaining(item.hintPart),
        },
      })
      expect(JSON.stringify(result)).not.toContain(secretVal)
      expect(JSON.stringify(result)).not.toContain('allowed file')
      expect(valid(result.structuredContent), JSON.stringify(valid.errors)).toBe(true)
    }
  })

  it('keeps legacy text errors while identifying stale revisions and size limits', async () => {
    const stale = await callTool('review_preview', { path, baseRevision: 'older', proposal: patch }, context)
    const legacy = JSON.parse(stale.content[0]!.text)
    expect(Object.keys(legacy).sort()).toEqual(['error', 'trust'])
    expect(stale.structuredContent).toEqual({ ...legacy, code: 'stale_revision' })
    expect(boundedText({ text: 'x'.repeat(200) }, 50).structuredContent.code).toBe('response_too_large')
    const outside = await callTool('review_open', { path: '../outside.json' }, context)
    expect(outside.isError).toBe(true)
    expect(outside.structuredContent.code).toBe('input_error')
  })

  it('keeps unknown capabilities separate from tool refusals', async () => {
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'review_apply' } }
    const answer = await handleMessage(JSON.stringify(request), context)
    expect(JSON.parse(answer!)).toMatchObject({ error: { code: -32602 } })
  })

  it('describes the control of a policy question: six fields of text and one date, and nothing else', () => {
    const validOutput = new Ajv2020().compile(TOOLS.find((tool) => tool.name === 'review_questions')!.outputSchema)
    const question = { ruleId: 'access/who-reads', packId: 'policy/access', severity: 'warn', kind: 'advisory', question: 'Who can read this?', why: 'Access nobody named is access nobody checks.', targets: ['db'] }
    const answer = (control: unknown) => ({ trust: TRUST, file: path, revision: `sha256:${'a'.repeat(64)}`, questions: [{ ...question, control }] })
    const control = { source: 'Internal access standard', sourceVersion: '4.2', scope: 'Every store', owner: 'Security team', evidence: 'The access list', reviewBy: '2027-02-28' }

    expect(validOutput(answer(control)), JSON.stringify(validOutput.errors)).toBe(true)
    expect(validOutput(answer({ owner: 'Security team' }))).toBe(true)
    for (const wrong of [{ internalId: 'c-1' }, { ...control, owner: 42 }, { ...control, owner: 'x'.repeat(501) }, { ...control, reviewBy: '2027-2-28' }, { ...control, reviewBy: '2027-02-28T00:00:00Z' }]) {
      expect(validOutput(answer(wrong)), JSON.stringify(wrong)).toBe(false)
    }
  })
})
