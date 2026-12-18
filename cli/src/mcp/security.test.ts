import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import { MAX_FILE_BYTES } from '../readInput.ts'
import { allowedRoots } from './paths.ts'
import { MAX_MESSAGE_BYTES, handleMessage, serveMcp } from './server.ts'
import type { McpContext } from './tools.ts'

/*
 * The boundary end to end, over the protocol rather than the helpers: what may be reached, what
 * may be returned, and what the server never does.
 */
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

type ToolAnswer = { text: string; isError: boolean }

describe('the MCP trust boundary', () => {
  let base: string
  let root: string
  let outside: string
  let context: McpContext

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'sruja-mcp-security-'))
    root = join(base, 'allowed')
    outside = join(base, 'outside')
    await mkdir(root)
    await mkdir(outside)
    await writeFile(join(root, 'diagram.json'), JSON.stringify(DIAGRAM))
    await writeFile(join(outside, 'secret.json'), JSON.stringify(DIAGRAM))
    await symlink(join(outside, 'secret.json'), join(root, 'link.json'))
    await symlink(outside, join(root, 'linkdir'))
    await writeFile(join(root, 'huge.json'), Buffer.alloc(MAX_FILE_BYTES + 1))
    context = { roots: await allowedRoots([root]), registry: nodeRegistry() }
  })

  afterAll(async () => {
    await rm(base, { recursive: true, force: true })
  })

  async function call(name: string, args: Record<string, unknown>): Promise<ToolAnswer> {
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }
    const answer = JSON.parse((await handleMessage(JSON.stringify(request), context)) ?? '') as {
      result?: { content: { text: string }[]; isError?: boolean }
      error?: { message: string }
    }
    if (answer.error) return { text: answer.error.message, isError: true }
    return { text: answer.result?.content[0]?.text ?? '', isError: answer.result?.isError === true }
  }

  async function openRevision(): Promise<string> {
    const opened = await call('review_open', { path: 'diagram.json' })
    return (JSON.parse(opened.text) as { revision: string }).revision
  }

  it('refuses every way out of the granted directory', async () => {
    const refused = ['../outside/secret.json', join(outside, 'secret.json'), 'link.json', 'linkdir/secret.json', '/etc/hosts', 'missing.json', 'linkdir']
    for (const path of refused) {
      expect((await call('review_open', { path })).isError, path).toBe(true)
    }
  })

  it('refuses a file over the size cap', async () => {
    const answer = await call('review_open', { path: 'huge.json' })
    expect(answer.isError).toBe(true)
    expect(answer.text).toContain(String(MAX_FILE_BYTES))
  })

  it('refuses a JSON-RPC message over the size cap', async () => {
    const lines: string[] = []
    await serveMcp(context, (async function* () { yield 'x'.repeat(MAX_MESSAGE_BYTES + 1) })(), (line) => lines.push(line))
    expect(lines.join('\n')).toContain('too large')
  })

  it('labels what it returns as untrusted data', async () => {
    const answer = await call('review_open', { path: 'diagram.json' })
    expect(answer.isError).toBe(false)
    expect((JSON.parse(answer.text) as { trust: string }).trust).toContain('untrusted')
  })

  it('writes nothing, for any tool', async () => {
    const before = await readFile(join(root, 'diagram.json'))
    const revision = await openRevision()
    await call('review_questions', { path: 'diagram.json' })
    await call('review_diff', { beforePath: 'diagram.json', afterPath: 'diagram.json' })
    await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal: { ...DIAGRAM, edges: [] } })
    expect(await readFile(join(root, 'diagram.json'))).toEqual(before)
  })

  it('refuses a stale revision and echoes the one it verified', async () => {
    const stale = await call('review_preview', { path: 'diagram.json', baseRevision: 'sha256:00', proposal: DIAGRAM })
    expect(stale.isError).toBe(true)
    expect(stale.text).toContain('stale revision')

    const revision = await openRevision()
    const fresh = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal: DIAGRAM })
    expect(fresh.isError).toBe(false)
    expect((JSON.parse(fresh.text) as { revision: string }).revision).toBe(revision)
  })

  it('cannot be made to reach a pack it does not have', async () => {
    const revision = await openRevision()
    const answer = await call('review_preview', { path: 'diagram.json', baseRevision: revision, proposal: { ...DIAGRAM, packs: [{ id: 'not-here' }] } })
    expect(answer.isError).toBe(true)
    expect(answer.text).toContain('not-here')
  })

  it('offers no apply tool', async () => {
    const answer = JSON.parse((await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), context)) ?? '') as {
      result: { tools: { name: string }[] }
    }
    expect(answer.result.tools.map((tool) => tool.name)).not.toContain('apply')
  })

  it('makes no network request', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('network is not allowed')
    })
    vi.stubGlobal('fetch', fetchSpy)
    try {
      await call('review_open', { path: 'diagram.json' })
      await call('review_diff', { beforePath: 'diagram.json', afterPath: 'diagram.json' })
    } finally {
      vi.unstubAllGlobals()
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
