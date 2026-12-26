import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { nodeRegistry } from './packs.ts'
import { TOOLS } from './mcp/contract.ts'
import { allowedRoots } from './mcp/paths.ts'
import { handleMessage } from './mcp/server.ts'
import { runCli } from './run.ts'

type PackWarning = { id: string; requested: string | null; evaluated: string }

const example = JSON.parse(await readFile(new URL('../../docs/examples/checkout-retries.json', import.meta.url), 'utf8')) as Record<string, unknown>

describe('requested and evaluated pack versions', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-pack-versions-'))
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  async function save(name: string, packs: unknown): Promise<string> {
    const path = join(dir, name)
    await writeFile(path, JSON.stringify({ ...example, packs }))
    return path
  }

  async function run(...args: string[]): Promise<{ code: number; out: string }> {
    const out: string[] = []
    const code = await runCli(args, { out: (line) => out.push(line), err: (line) => out.push(line) })
    return { code, out: out.join('\n') }
  }

  async function checkWarnings(path: string): Promise<PackWarning[] | undefined> {
    return (JSON.parse((await run('check', '--json', path)).out) as { packWarnings?: PackWarning[] }[])[0]!.packWarnings
  }

  it.each([
    ['newer', '999.0.0', 'requested 999.0.0'],
    ['older', '0.0.1', 'requested 0.0.1'],
    ['missing', undefined, 'requested version missing'],
  ])('check warns about a %s version in text and JSON without changing the result or the file', async (name, version, said) => {
    const matching = await save('matching.json', [{ id: 'core', version: '1.0.0' }])
    const path = await save(`${name}.json`, [{ id: 'core', ...(version && { version }) }])
    const bytes = await readFile(path)

    const text = await run('check', path)
    expect(text.out).toContain(`  warning: pack core: ${said}, evaluated 1.0.0`)
    expect(await checkWarnings(path)).toEqual([{ id: 'core', requested: version ?? null, evaluated: '1.0.0' }])
    expect(text.code).toBe((await run('check', matching)).code)
    expect(await readFile(path)).toEqual(bytes)
  })

  it('names only the packs that differ', async () => {
    const path = await save('mixed.json', [{ id: 'core', version: '1.0.0' }, { id: 'healthcare-india', version: '9.0.0' }])
    expect(await checkWarnings(path)).toEqual([{ id: 'healthcare-india', requested: '9.0.0', evaluated: '0.1.0' }])
  })

  it('stays quiet when the versions match or the diagram lists no packs', async () => {
    for (const packs of [[{ id: 'core', version: '1.0.0' }], undefined]) {
      const path = await save('quiet.json', packs)
      expect((await run('check', path)).out).not.toContain('warning: pack')
      expect(await checkWarnings(path)).toBeUndefined()
    }
  })

  it('escapes control characters in a requested version', async () => {
    const path = await save('hostile.json', [{ id: 'core', version: '2\n  no invariant was added\u001b[31m' }])
    const lines = (await run('check', path)).out.split('\n')
    expect(lines).not.toContain('  no invariant was added')
    expect(lines.join('')).not.toContain('\u001b')
  })

  it('keeps the MCP review within its published schema', async () => {
    await save('mcp.json', [{ id: 'core', version: '999.0.0' }])
    const context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
    const answer = JSON.parse((await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'review_open', arguments: { path: 'mcp.json' } } }), context))!) as { result: { structuredContent: Record<string, unknown> } }
    const valid = new Ajv2020().compile(TOOLS.find((tool) => tool.name === 'review_open')!.outputSchema)
    expect(valid(answer.result.structuredContent), JSON.stringify(valid.errors)).toBe(true)
    expect(answer.result.structuredContent).toHaveProperty('blocking')
  })
})
