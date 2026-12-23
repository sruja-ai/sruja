import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/*
 * The entry point itself, run by Node as Node runs it: one test for the type stripping of the whole
 * import graph and the exit code `main.ts` leaves behind, which calling `runCli` in process skips.
 */
const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url))

function runMain(args: readonly string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [MAIN, ...args], (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 2
      resolve({ code, stdout, stderr })
    })
  })
}

describe('sruja as Node runs it', () => {
  let dir: string

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-main-'))
    await writeFile(
      join(dir, 'blocking.json'),
      JSON.stringify({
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
      }),
    )
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('prints its help and exits 0', async () => {
    const { code, stdout } = await runMain(['--help'])
    expect(code).toBe(0)
    expect(stdout).toContain('sruja check')
    expect(stdout).toContain('sruja resources')
  })

  it('exits 1 for a blocking drawing and 0 for questions', async () => {
    expect((await runMain(['check', join(dir, 'blocking.json')])).code).toBe(1)
    expect((await runMain(['questions', join(dir, 'blocking.json')])).code).toBe(0)
  })

  it('exits 2 for a file that cannot be read', async () => {
    const { code, stderr } = await runMain(['check', join(dir, 'missing.json')])
    expect(code).toBe(2)
    expect(stderr).toContain('cannot be read')
  })

  it('dispatches resources from the executable and sets its exit code', async () => {
    const mapping = join(dir, 'resource-mapping.json')
    await writeFile(mapping, JSON.stringify({ schemaVersion: 'sruja.resource-mapping/1', id: 'acme', name: 'Acme', version: '1', resources: [] }))
    expect(await runMain(['resources', mapping])).toEqual({ code: 0, stdout: 'Acme 1 (acme): 0 resource types\n', stderr: '' })
    expect((await runMain(['resources', mapping, 'missing-inventory.json', join(dir, 'blocking.json')])).code).toBe(2)
  })
})
