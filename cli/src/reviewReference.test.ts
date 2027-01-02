import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from './run.ts'
import type { Io } from './run.ts'

function recorder() {
  const out: string[] = []
  const err: string[] = []
  return { out, err, io: { out: (line: string) => out.push(line), err: (line: string) => err.push(line) } satisfies Io }
}

const fixture = (name: string) => fileURLToPath(new URL(`../../docs/examples/${name}`, import.meta.url))
let temporary: string | undefined

afterEach(async () => {
  if (temporary) await rm(temporary, { recursive: true, force: true })
  temporary = undefined
})

describe('developer review reference examples', () => {
  it('runs the documented check and recovery diff commands with their real statuses and output', async () => {
    const incident = fixture('checkout-incident.json')
    const fixed = fixture('checkout-fixed.json')

    const blocked = recorder()
    expect(await runCli(['check', incident], blocked.io)).toBe(1)
    expect(blocked.out.join('\n')).toContain('core/core-retry-amplification')
    expect(blocked.out.join('\n')).toContain('blocked by 1 invariant finding')

    const recovered = recorder()
    expect(await runCli(['check', fixed], recovered.io)).toBe(0)

    const recoveryDiff = recorder()
    expect(await runCli(['diff', '--gate', incident, fixed], recoveryDiff.io)).toBe(0)
    expect(recoveryDiff.out.join('\n')).toContain('no invariant was added')

    const regressedDiff = recorder()
    expect(await runCli(['diff', '--gate', fixed, incident], regressedDiff.io)).toBe(1)
    expect(regressedDiff.out.join('\n')).toContain('new invariant: core-retry-amplification')
  })

  it('returns input-error status 2 for malformed JSON and reports the parse failure', async () => {
    temporary = await mkdtemp(join(tmpdir(), 'sruja-review-reference-'))
    const malformed = join(temporary, 'broken.json')
    await writeFile(malformed, '{')
    const result = recorder()

    expect(await runCli(['check', malformed], result.io)).toBe(2)
    expect(result.err.join('\n')).toMatch(/JSON|parse|Unexpected/i)
  })
})
