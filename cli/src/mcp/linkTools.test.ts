import { Ajv2020 } from 'ajv/dist/2020.js'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import { allowedRoots } from './paths.ts'
import { handleMessage } from './server.ts'
import { TOOLS, TRUST } from './contract.ts'
import { linkToolsFor } from './linkTools.ts'
import { callTool } from './tools.ts'
import type { McpContext } from './tools.ts'
import { LinkHost } from '../link/linkHost.ts'
import { createLinkSession } from '../link/session.ts'

const FILE = '/work/project/architecture/orders.json'
const DIAGRAM = {
  version: 1,
  nodes: [
    { id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } },
    { id: 'db', type: 'database', name: 'Orders DB', props: { replicas: 1, backups: true } },
  ],
  edges: [{ id: 'save', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 1000, retries: 3 } }],
}
const opened = (name = 'orders') => ({ name, diagram: DIAGRAM, selection: { nodes: ['svc'], edges: [] } })
const PATCH = { patchVersion: 1, operations: [{ op: 'update', target: 'block', id: 'svc', changes: { props: { instances: 2 } } }] }
const ask = (baseRevision: string) => ({ baseRevision, patch: PATCH, reason: 'Two instances behind the load balancer.', source: { file: 'infra/main.tf', line: 12 } })

type Answer = { text: string; isError: boolean; structured: Record<string, unknown> }

/** Shares what is open and gives its revision, failing the test when the session refuses it. */
function revisionOf(link: { share: (value: unknown) => { ok: true; revision: string } | { ok: false } }, value: unknown): string {
  const shared = link.share(value)
  if (!shared.ok) throw new Error('the session refused what the test shared')
  return shared.revision
}

describe('the link tools of the MCP server', () => {
  const registry = nodeRegistry()
  const hostWith = () => new LinkHost({ roots: [], registry, editor: () => Promise.reject(new Error('not opened here')) })
  const contextWith = async (): Promise<McpContext> => ({ roots: await allowedRoots([tmpdir()]), registry, link: createLinkSession({ file: FILE }) })

  async function call(name: string, args: Record<string, unknown>, context: McpContext): Promise<Answer> {
    const answer = JSON.parse((await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), context)) ?? '') as {
      result?: { content: { text: string }[]; isError?: boolean; structuredContent: Record<string, unknown> }
      error?: { code: number }
    }
    if (answer.error) return { text: `rpc error ${answer.error.code}`, isError: true, structured: {} }
    return { text: answer.result?.content[0]?.text ?? '', isError: answer.result?.isError === true, structured: answer.result?.structuredContent ?? {} }
  }

  const listed = async (context: McpContext) =>
    ((JSON.parse((await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context)) ?? '') as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name))

  it('are offered only while the link is on, and stay unknown to the server without it', async () => {
    const plain: McpContext = { roots: await allowedRoots([tmpdir()]), registry }
    expect(await listed(plain)).toEqual(TOOLS.map((tool) => tool.name))
    expect(await listed(await contextWith())).toEqual([...TOOLS.map((tool) => tool.name), 'open_diagram', 'suggest_change', 'stop_link'])
    expect((await call('open_diagram', {}, plain)).text).toBe('rpc error -32602')
    expect(JSON.parse((await callTool('open_diagram', {}, plain)).content[0]?.text ?? '{}')).toMatchObject({ error: 'there is no tool named "open_diagram"' })
  })

  it('describe themselves with self-contained schemas, with no schema combination at the root', async () => {
    const ajv = new Ajv2020()
    const required = ['suggest_change', 'open_editor']
    const tools = linkToolsFor({ ...(await contextWith()), linkHost: hostWith() })
    expect(tools).toHaveLength(4)
    for (const tool of tools) {
      expect(['oneOf', 'anyOf', 'allOf'].filter((keyword) => keyword in tool.inputSchema), tool.name).toEqual([])
      expect(tool.outputSchema.oneOf, tool.name).toHaveLength(2)
      expect(ajv.compile(tool.inputSchema)({}), tool.name).toBe(!required.includes(tool.name))
      expect(ajv.compile(tool.inputSchema)({ baseRevision: 'sha256:00', patch: PATCH, reason: '', source: { file: 'a' } })).toBe(false)
      if (tool.name === 'suggest_change') expect(ajv.compile(tool.inputSchema)(ask(`sha256:${'a'.repeat(64)}`))).toBe(true)
    }
  })

  it('read the open diagram as the person has it now, labelled as untrusted data', async () => {
    const context = await contextWith()
    const link = context.link!
    const before = await call('open_diagram', {}, context)
    expect(before.isError).toBe(false)
    expect(before.structured).toEqual({ trust: TRUST, file: FILE, fileRevision: null })
    expect(JSON.parse(before.text)).toEqual(before.structured)

    const revision = revisionOf(link, opened())
    link.fileIs(`sha256:${'b'.repeat(64)}`)
    const read = await call('open_diagram', {}, context)
    expect(read.structured).toEqual({
      trust: TRUST, file: FILE, fileRevision: `sha256:${'b'.repeat(64)}`, revision, name: 'orders', selection: { nodes: ['svc'], edges: [] }, diagram: DIAGRAM,
    })
    const valid = new Ajv2020().compile(linkToolsFor(context).find((tool) => tool.name === 'open_diagram')!.outputSchema)
    expect(valid(read.structured), JSON.stringify(valid.errors)).toBe(true)
    expect(valid({ ...before.structured, revision: 'nonsense' })).toBe(false)
    expect(valid({ ...read.structured, selection: { nodes: 'svc', edges: [] } })).toBe(false)
  })

  it('hold one suggestion against the open revision, and refuse one made against an older diagram', async () => {
    const context = await contextWith()
    const link = context.link!
    const none = await call('suggest_change', ask(`sha256:${'0'.repeat(64)}`), context)
    expect(none.structured).toMatchObject({ trust: TRUST, code: 'input_error' })
    expect(none.text).toContain('nothing is shared')

    const revision = revisionOf(link, opened())
    const stale = await call('suggest_change', ask(`sha256:${'0'.repeat(64)}`), context)
    expect(stale.isError).toBe(true)
    expect(stale.structured.code).toBe('stale_revision')
    expect(stale.text).toContain(`the open diagram is now ${revision}`)
    expect(stale.text).toContain(`sha256:${'0'.repeat(64)}`)
    expect(stale.structured.repair).toBeUndefined()

    const held = await call('suggest_change', ask(revision), context)
    expect(held.isError).toBe(false)
    expect(held.structured).toEqual({
      trust: TRUST, file: FILE, revision, held: true,
      suggestion: { baseRevision: revision, patch: PATCH, reason: 'Two instances behind the load balancer.', source: { file: 'infra/main.tf', line: 12 } },
    })
    // The page reads it beside what is open, and nothing was applied.
    expect(link.opened?.diagram).toBe(DIAGRAM)
    expect(link.suggestion?.patch).toEqual(PATCH)

    const waiting = await call('suggest_change', ask(revision), context)
    expect(waiting.isError).toBe(true)
    expect(waiting.structured.code).toBe('input_error')
    expect(waiting.text).toContain('waiting')

    // The person drew on: a new suggestion against what is open takes the stale one's place.
    const next = revisionOf(link, opened('orders v2'))
    expect((await call('suggest_change', ask(next), context)).isError).toBe(false)
    expect(link.suggestion?.baseRevision).toBe(next)
    expect((await call('open_diagram', {}, context)).structured.suggestion).toMatchObject({ baseRevision: next })
  })

  it('refuse a patch that does not hold against the open diagram, pointing at the operation without echoing private values', async () => {
    const context = await contextWith()
    const link = context.link!
    const revision = revisionOf(link, opened())
    const valid = new Ajv2020().compile(linkToolsFor(context).find((tool) => tool.name === 'suggest_change')!.outputSchema)
    const secret = 'private/~' + 'x'.repeat(400)
    const cases = [
      { patch: { ...PATCH, operations: [...PATCH.operations, { op: 'update', target: 'block', id: secret, changes: { name: 'x' } }] }, suffix: '/operations/1/id', expectedType: 'string', hint: 'Block id not found' },
      { patch: { ...PATCH, operations: [...PATCH.operations, { op: 'update', target: 'block', id: 'svc', changes: { [secret]: 1 } }] }, suffix: '/operations/1/changes', expectedType: 'object', hint: undefined },
      { patch: { ...PATCH, operations: [...PATCH.operations, { op: 'add', target: 'block', value: { id: 'svc', name: 'Dup', type: 'service', props: { instances: secret } } }] }, suffix: '/operations/1/value/props/instances', expectedType: 'integer', hint: 'integer' },
    ]
    for (const item of cases) {
      const answer = await call('suggest_change', { ...ask(revision), patch: item.patch }, context)
      expect(answer.isError).toBe(true)
      expect(answer.structured.code, JSON.stringify(item.suffix)).toBe('input_error')
      expect(answer.structured.repair).toMatchObject({ operationIndex: 1, pointer: `/patch${item.suffix}`, expectedType: item.expectedType })
      if (item.hint !== undefined) expect((answer.structured.repair as { hint: string }).hint).toContain(item.hint)
      expect(answer.text).not.toContain('private/~')
      expect(valid(answer.structured), JSON.stringify(valid.errors)).toBe(true)
      expect(link.suggestion).toBeNull()
    }
    for (const patch of [{ patchVersion: 99, operations: [] }, { patchVersion: 1, operations: 'no' }, { nodes: [], edges: [] }, null, { ...PATCH, extra: true }]) {
      const answer = await call('suggest_change', { ...ask(revision), patch }, context)
      expect(answer.isError, JSON.stringify(patch)).toBe(true)
      expect(answer.structured.code).toBe('input_error')
      expect(answer.structured.repair).toMatchObject({ pointer: expect.stringMatching(/^\/patch/) })
    }
  })

  it('refuse a patch that carries more than a patch does, so no evidence or decision rides on a suggestion', async () => {
    const context = await contextWith()
    const link = context.link!
    const revision = revisionOf(link, opened())
    for (const extra of [{ policyRecords: [{ id: 'r1', kind: 'decision', decision: 'accepted' }] }, { evidence: { instances: { origin: 'human' } } }, { packs: [{ id: 'core' }] }]) {
      const answer = await call('suggest_change', { ...ask(revision), patch: { ...PATCH, ...extra } }, context)
      expect(answer.isError, Object.keys(extra)[0]).toBe(true)
      expect(answer.structured.code).toBe('input_error')
      expect(answer.structured.repair).toMatchObject({ pointer: '/patch' })
      expect(link.suggestion).toBeNull()
    }
  })

  it('refuse a change whose property value the diagram would not hold, pointing at the property', async () => {
    const context = await contextWith()
    const link = context.link!
    const revision = revisionOf(link, opened())
    const patch = { patchVersion: 1, operations: [{ op: 'update', target: 'block', id: 'svc', changes: { props: { instances: 'two' } } }] }
    const answer = await call('suggest_change', { ...ask(revision), patch }, context)
    expect(answer.isError).toBe(true)
    expect(answer.structured.code).toBe('input_error')
    expect(answer.structured.repair).toMatchObject({ operationIndex: 0, pointer: '/patch/operations/0/changes/props/instances', expectedType: 'integer' })
    expect(link.suggestion).toBeNull()
    // The same change with a value the block holds is held.
    const held = await call('suggest_change', { ...ask(revision), patch: { ...patch, operations: [{ ...patch.operations[0], changes: { props: { instances: 3 } } }] } }, context)
    expect(held.isError).toBe(false)
    expect(link.suggestion?.patch).toMatchObject({ operations: [{ changes: { props: { instances: 3 } } }] })
  })

  it('refuse a reason or source that is not whole', async () => {
    const context = await contextWith()
    const revision = revisionOf(context.link!, opened())
    for (const bad of [{ ...ask(revision), reason: '' }, { ...ask(revision), source: { file: '' } }, { ...ask(revision), source: { file: 'a.ts', line: 0 } }, { ...ask(revision), baseRevision: 'older' }]) {
      const answer = await call('suggest_change', bad, context)
      expect(answer.isError, JSON.stringify(bad)).toBe(true)
      expect(answer.structured.code).toBe('input_error')
      expect(answer.structured.repair).toMatchObject({ pointer: expect.stringMatching(/^\/(baseRevision|reason|source|source\/line)$/) })
    }
  })

  it('stop the link at once, and refuse everything after it', async () => {
    const context = await contextWith()
    const link = context.link!
    const revision = revisionOf(link, opened())
    const stopped = await call('stop_link', {}, context)
    expect(stopped.isError).toBe(false)
    expect(stopped.structured).toEqual({ trust: TRUST, file: FILE, stopped: true })

    for (const [name, args] of [['open_diagram', {}], ['suggest_change', ask(revision)], ['stop_link', {}]] as const) {
      const after = await call(name, args, context)
      expect(after.isError, name).toBe(true)
      expect(after.structured.code, name).toBe('input_error')
      expect(after.text, name).toContain('stopped')
    }
    // The tools are still listed, so a client that read the list once is not left calling nothing.
    expect(await listed(context)).toContain('stop_link')
  })
})
