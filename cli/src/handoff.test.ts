import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { runCli } from './run.ts'
import { revisionOf } from './readInput.ts'

const root = await mkdtemp(join(process.cwd(), '.handoff-'))
afterEach(async () => { await rm(root, { force: true, recursive: true }) })
const base = { version: 1, nodes: [{ id: 'api', name: 'private title', type: 'service', props: { instances: 1 }, notes: 'private transcript',
  externalLinks: [{ url: 'https://example.org/work?token=private', label: 'private' }] }], edges: [] }
const task = {
  version: 1, intent: 'reliability', decision: 'proposed', baseRevision: revisionOf(Buffer.from(JSON.stringify(base))),
  proposal: { patchVersion: 1, operations: [{ target: 'block', op: 'update', id: 'api', changes: { props: { instances: 3 }, name: 'private new name' } }] },
}

it('rechecks task fields against local bytes, omits private values, and never applies the proposal', async () => {
  const files = ['before.json', 'task.json', 'now.json'].map(name => join(root, name))
  async function check(json = true) {
    const lines: string[] = []
    const output = (line: string) => lines.push(line)
    const code = await runCli(['handoff', ...files, ...(json ? ['--json'] : [])], { out: output, err: output })
    const text = lines.join('\n')
    expect(text).not.toMatch(/private|example.org|\.handoff-/)
    return { code, text }
  }
  const save = (i: number, value: unknown) => writeFile(files[i]!, JSON.stringify(value))
  await Promise.all([save(0, base), save(1, task), save(2, base)])
  const start = await check()
  expect(start.code, start.text).toBe(0)
  expect(JSON.parse(start.text)).toMatchObject({ stale: false, reviewRequired: true, changes: [
    { field: 'name', status: 'pending' }, { field: 'props.instances', status: 'pending' },
  ] })
  const current = structuredClone(base)
  current.nodes[0]!.props.instances = 3
  await save(2, current)
  const partial = await check()
  expect(JSON.parse(partial.text)).toMatchObject({ stale: true, changes: [
    { field: 'name', status: 'pending' }, { field: 'props.instances', status: 'present', references: 1 },
  ] })
  expect((await check(false)).text).toContain('present')
  current.nodes[0]!.name = 'private other name'
  await save(2, current)
  expect(JSON.parse((await check()).text).changes[0].status).toBe('conflict')
  expect(await readFile(files[2]!, 'utf8')).toBe(JSON.stringify(current))
  const replace = (operations: unknown[]) => save(1, { ...task, proposal: { patchVersion: 1, operations } })
  await replace([{ op: 'remove', target: 'block', id: 'api' }, { op: 'add', target: 'block', value: { ...current.nodes[0], externalLinks: [] } }])
  expect((await check()).code).toBe(2)
  await replace([{ op: 'remove', target: 'block', id: 'api' }])
  await save(2, { ...base, edges: [{ id: 'loop', from: 'api', to: 'api', props: {} }] })
  expect(JSON.parse((await check()).text).blocked).toBe(true)
  await replace([{ op: 'add', target: 'connection', value: { id: 'loop', from: 'api', to: 'api', props: {} } }])
  await save(2, { ...base, nodes: [] })
  expect(JSON.parse((await check()).text).blocked).toBe(true)
  await save(1, task)
  await save(0, current)
  expect((await check()).code).toBe(2)
  await save(0, base)
  await rm(files[2]!)
  expect((await check()).code).toBe(2)
  await symlink(files[0]!, files[2]!)
  expect((await check()).code).toBe(2)
})
