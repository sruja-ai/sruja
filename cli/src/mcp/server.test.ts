import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import { allowedRoots } from './paths.ts'
import { PROTOCOL_VERSION, SERVER_INFO, handleMessage } from './server.ts'
import pkg from '../../../package.json' with { type: 'json' }
import type { McpContext } from './tools.ts'
import { CUSTOM } from '../testing/custom.ts'

type Answer = { id: unknown; result?: Record<string, unknown>; error?: { code: number; message: string } }

const DIAGRAM = {
  version: 1,
  nodes: [
    { id: 'caller', type: 'service', name: 'Caller', props: { instances: 2 } },
    { id: 'svc', type: 'service', name: 'Service', props: { instances: 2 } },
    { id: 'db', type: 'database', name: 'DB', props: { replicas: 2, backups: true } },
  ],
  edges: [
    { id: 'e1', from: 'caller', to: 'svc', props: { call: 'sync', timeoutMs: 1000 } },
    { id: 'e2', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 1000, retries: 3 } },
  ],
}

describe('the MCP server over stdio', () => {
  let dir: string
  let context: McpContext

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-mcp-server-'))
    await writeFile(join(dir, 'diagram.json'), JSON.stringify(DIAGRAM))
    context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  async function ask(message: unknown): Promise<Answer> {
    const answer = await handleMessage(JSON.stringify(message), context)
    expect(answer).not.toBeNull()
    return JSON.parse(answer ?? '') as Answer
  }

  async function call(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
    const answer = await ask({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } })
    const result = answer.result as { content: { type: string; text: string }[]; isError?: boolean }
    return { text: result.content[0]?.text ?? '', isError: result.isError === true }
  }

  it('answers initialize with the protocol it speaks', async () => {
    const answer = await ask({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    expect(answer.result?.protocolVersion).toBe(PROTOCOL_VERSION)
  })

  it('answers initialize with the version the root package carries', async () => {
    const answer = await ask({ jsonrpc: '2.0', id: 6, method: 'initialize', params: {} })
    expect(answer.result?.serverInfo).toEqual({ name: SERVER_INFO.name, version: pkg.version })
  })

  it('takes no answer for a notification', async () => {
    expect(await handleMessage(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), context)).toBeNull()
  })

  it('lists the review tools', async () => {
    const answer = await ask({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    const tools = answer.result?.tools as { name: string }[]
    expect(tools.map((tool) => tool.name)).toEqual(['draw_diagram', 'system_context', 'review_open', 'review_questions', 'review_diff', 'review_preview', 'resource_compare'])
  })

  it('opens a diagram and returns its revision and labelled questions', async () => {
    const { text, isError } = await call('review_open', { path: 'diagram.json' })
    expect(isError).toBe(false)
    const data = JSON.parse(text) as { trust: string; revision: string; questions: { kind: string }[]; blocking: { ruleId: string; targetId: string }[] }
    expect(data.trust).toContain('untrusted')
    expect(data.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(data.questions.some((question) => question.kind === 'invariant')).toBe(true)
    expect(data.blocking).toContainEqual(expect.objectContaining({ ruleId: 'core-timeout-budget', targetId: 'e2' }))
  })

  it('previews a proposal in memory when the revision is current', async () => {
    const opened = await call('review_open', { path: 'diagram.json' })
    const revision = (JSON.parse(opened.text) as { revision: string }).revision
    const before = await readFile(join(dir, 'diagram.json'))

    const proposal = {
      ...DIAGRAM,
      edges: [
        { id: 'e1', from: 'caller', to: 'svc', props: { call: 'sync', timeoutMs: 1000 } },
        { id: 'e2', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 500 } },
      ],
    }
    const { text, isError } = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal })

    expect(isError).toBe(false)
    const data = JSON.parse(text) as { revision: string; applied: boolean; blocking: { ruleId: string; targetId: string }[] }
    expect(data.revision).toBe(revision)
    expect(data.applied).toBe(false)
    expect(data.blocking.map((finding) => finding.ruleId)).not.toContain('core-timeout-budget')
    // The changed timeout is the agent's guess, so the review asks for it to be confirmed.
    expect(data.blocking).toContainEqual(expect.objectContaining({ ruleId: 'core-unconfirmed-evidence', targetId: 'e2' }))
    // Nothing was written: the file still holds exactly the bytes the revision names.
    expect(await readFile(join(dir, 'diagram.json'))).toEqual(before)
  })

  it('does not let a dependency change clear a violation without a confirmation', async () => {
    const opened = await call('review_open', { path: 'diagram.json' })
    const revision = (JSON.parse(opened.text) as { revision: string }).revision
    // A dependency line has no traffic to decide, so the timeout rule is not asked of it. The
    // change is still the agent's guess, and the review must keep saying so.
    const proposal = { ...DIAGRAM, edges: DIAGRAM.edges.map((edge) => (edge.id === 'e2' ? { ...edge, props: { ...edge.props, interaction: 'depends' } } : edge)) }

    const { text, isError } = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal })

    expect(isError).toBe(false)
    const data = JSON.parse(text) as { blocking: { ruleId: string; targetId: string }[] }
    expect(data.blocking.map((finding) => finding.ruleId)).not.toContain('core-timeout-budget')
    expect(data.blocking).toContainEqual(expect.objectContaining({ ruleId: 'core-unconfirmed-evidence', targetId: 'e2' }))
  })

  it('marks nothing as a guess where the agent changed nothing', async () => {
    const opened = await call('review_open', { path: 'diagram.json' })
    const revision = (JSON.parse(opened.text) as { revision: string }).revision

    const { text, isError } = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal: DIAGRAM })

    expect(isError).toBe(false)
    const data = JSON.parse(text) as { questions: { ruleId: string }[] }
    expect(data.questions.map((question) => question.ruleId)).not.toContain('core-unconfirmed-evidence')
  })

  it('previews a drawing that defines its own block types, without losing their rules', async () => {
    await writeFile(join(dir, 'custom.json'), JSON.stringify(CUSTOM))
    const opened = await call('review_open', { path: 'custom.json' })
    expect(opened.isError).toBe(false)
    const revision = (JSON.parse(opened.text) as { revision: string }).revision

    // The proposal leaves out the definitions the file had; the preview still runs their rules.
    const { blocks: _blocks, ...withoutBlocks } = CUSTOM
    const { text, isError } = await call('review_preview', { path: 'custom.json', baseRevision: revision, proposal: withoutBlocks })

    expect(isError).toBe(false)
    const data = JSON.parse(text) as { packs: { id: string }[]; blocking: { ruleId: string; targetId: string }[] }
    expect(data.packs.map((pack) => pack.id)).toContain('custom')
    expect(data.blocking).toContainEqual(expect.objectContaining({ ruleId: 'core-timeout-budget', targetId: 'e2' }))
  })

  it('asks the policies of the file whatever a proposal says of them', async () => {
    const rule = { id: 'who', severity: 'warn', appliesTo: ['node'], question: 'Who runs this?', why: 'Someone has to.' }
    const policy = { schemaVersion: 1, id: 'acme', name: 'Acme rules', version: '1.0.0', maintainer: 'Platform', description: '', rules: [rule], turnsOff: ['core-db-no-backup'] }
    await writeFile(join(dir, 'policy.json'), JSON.stringify({ ...DIAGRAM, policies: [policy] }))
    const revision = (JSON.parse((await call('review_open', { path: 'policy.json' })).text) as { revision: string }).revision

    for (const policies of [undefined, [{ ...policy, id: 'mine', turnsOff: ['core-timeout-missing'] }]]) {
      const { text, isError } = await call('review_preview', { path: 'policy.json', baseRevision: revision, proposal: { ...DIAGRAM, policies } })
      expect(isError).toBe(false)
      const data = JSON.parse(text) as { packs: { id: string }[]; questions: { ruleId: string }[] }
      expect(data.packs.filter((pack) => pack.id.startsWith('policy/'))).toEqual([{ id: 'policy/acme', version: '1.0.0', name: 'Acme rules 1.0.0', turnsOff: ['core-db-no-backup'] }])
      expect(data.questions.map((question) => question.ruleId)).toContain('acme/who')
    }
  })

  it('refuses a stale revision', async () => {
    const { text, isError } = await call('review_preview', { path: 'diagram.json', baseRevision: 'sha256:00', proposal: DIAGRAM })
    expect(isError).toBe(true)
    expect(text).toContain('stale revision')
  })

  it('refuses a path outside the granted directories', async () => {
    const { text, isError } = await call('review_open', { path: '/etc/hosts' })
    expect(isError).toBe(true)
    expect(text).toContain('outside the directories')
  })

  it('refuses a proposal that is not a diagram', async () => {
    const opened = await call('review_open', { path: 'diagram.json' })
    const revision = (JSON.parse(opened.text) as { revision: string }).revision
    const { text, isError } = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal: { nothing: true } })
    expect(isError).toBe(true)
    expect(text).toContain('must be one diagram object')
  })

  it('previews a patch over the open file, says what it changed, and writes nothing', async () => {
    const opened = await call('review_open', { path: 'diagram.json' })
    const revision = (JSON.parse(opened.text) as { revision: string }).revision
    const before = await readFile(join(dir, 'diagram.json'))
    const patch = {
      patchVersion: 1,
      operations: [
        { op: 'update', target: 'connection', id: 'e2', changes: { props: { timeoutMs: 500 } } },
        { op: 'add', target: 'block', value: { id: 'cache', type: 'cache', name: 'Cache', props: { instances: 2 } } },
      ],
    }

    const { text, isError } = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal: patch })

    expect(isError).toBe(false)
    const data = JSON.parse(text) as { applied: boolean; changed: { blocksAdded: string[]; connectionsChanged: { id: string; fields: string[] }[] }; blocking: { ruleId: string; targetId: string }[] }
    expect(data.applied).toBe(false)
    expect(data.changed.blocksAdded).toEqual(['cache'])
    expect(data.changed.connectionsChanged).toEqual([{ id: 'e2', fields: ['props.timeoutMs'] }])
    // The patched timeout is the agent's guess, so the review asks for it to be confirmed.
    expect(data.blocking).toContainEqual(expect.objectContaining({ ruleId: 'core-unconfirmed-evidence', targetId: 'e2' }))
    expect(await readFile(join(dir, 'diagram.json'))).toEqual(before)
  })

  it('refuses a patch of an unknown version, or one that would leave a dangling connection', async () => {
    const opened = await call('review_open', { path: 'diagram.json' })
    const revision = (JSON.parse(opened.text) as { revision: string }).revision
    const before = await readFile(join(dir, 'diagram.json'))

    const version = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal: { patchVersion: 99, operations: [] } })
    expect(version.isError).toBe(true)
    expect(version.text).toContain('not supported')

    const dangling = await call('review_preview', {
      path: 'diagram.json',
      baseRevision: revision,
      proposal: { patchVersion: 1, operations: [{ op: 'remove', target: 'block', id: 'db' }] },
    })
    expect(dangling.isError).toBe(true)
    expect((JSON.parse(dangling.text) as { error: string }).error).toContain('ends at "db"')
    expect(await readFile(join(dir, 'diagram.json'))).toEqual(before)
  })

  it('refuses a proposal that carries a control character or too long a value', async () => {
    const opened = await call('review_open', { path: 'diagram.json' })
    const revision = (JSON.parse(opened.text) as { revision: string }).revision
    const proposal = { ...DIAGRAM, nodes: DIAGRAM.nodes.map((node, at) => (at === 0 ? { ...node, name: 'bad\u0000name' } : node)) }

    const { text, isError } = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal })

    expect(isError).toBe(true)
    expect(text).toContain('control character')
    expect(text).toContain('nodes[0].name')
  })

  it('diffs two versions of a drawing', async () => {
    await writeFile(join(dir, 'after.json'), JSON.stringify({ ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'api', type: 'service', name: 'API', props: { instances: 2 } }] }))
    const { text, isError } = await call('review_diff', { beforePath: 'diagram.json', afterPath: 'after.json' })
    expect(isError).toBe(false)
    expect((JSON.parse(text) as { lines: string[] }).lines).toContain('+ API (service)')
  })

  it('answers the questions alone when asked for them', async () => {
    const { text, isError } = await call('review_questions', { path: 'diagram.json' })
    expect(isError).toBe(false)
    const data = JSON.parse(text) as { questions: unknown[]; blocking?: unknown }
    expect(data.questions.length).toBeGreaterThan(0)
    expect(data.blocking).toBeUndefined()
  })

  it('answers malformed and unknown requests with JSON-RPC errors', async () => {
    const malformed = JSON.parse((await handleMessage('{ no', context)) ?? '') as Answer
    expect(malformed.error?.code).toBe(-32700)
    const unknown = await ask({ jsonrpc: '2.0', id: 3, method: 'no/such' })
    expect(unknown.error?.code).toBe(-32601)
    const noName = await ask({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: {} })
    expect(noName.error?.code).toBe(-32602)
    const noTool = await ask({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'no/such' } })
    expect(noTool.error?.code).toBe(-32602)
  })
})
