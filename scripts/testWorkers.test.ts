import { describe, expect, it, vi } from 'vitest'
import { testWorkerLimit } from './testWorkers.ts'

const env = { VITEST: 'true', ORCA_CLI_COMMAND: '/usr/local/bin/orca' }
const agents = (count: number) => JSON.stringify({
  ok: true,
  result: { agents: Array.from({ length: count }, () => ({ state: 'working', hostId: 'local' })) },
})

describe('Vitest worker limits in Orca', () => {
  it('shares the available CPUs across working agents with at most two workers each', () => {
    expect(testWorkerLimit(env, () => agents(2), 15)).toBe(2)
    expect(testWorkerLimit(env, () => agents(5), 8)).toBe(1)
    expect(testWorkerLimit(env, () => agents(4), 2)).toBe(1)
  })

  it('leaves solo runs alone and ignores idle and remote agents', () => {
    const list = [{ state: 'working', hostId: 'local' }, { state: 'done', hostId: 'local' },
      { state: 'working', hostId: 'remote' }]
    expect(testWorkerLimit(env, () => JSON.stringify({ ok: true, result: { agents: list } }))).toBeUndefined()
    expect(testWorkerLimit(env, () => agents(0))).toBeUndefined()
  })

  it('does not query Orca during builds, CI, worker imports, explicit overrides or outside Orca', () => {
    const query = vi.fn(() => agents(3))
    for (const change of [
      { VITEST: undefined }, { CI: 'true' }, { VITEST_WORKER_ID: '1' },
      { VITEST_MAX_WORKERS: '3' }, { ORCA_CLI_COMMAND: undefined },
    ]) expect(testWorkerLimit({ ...env, ...change }, query)).toBeUndefined()
    expect(query).not.toHaveBeenCalled()
  })

  it('keeps the Vitest default when status is unavailable', () => {
    expect(testWorkerLimit(env, () => { throw new Error('timeout') })).toBeUndefined()
    expect(testWorkerLimit(env, () => 'invalid')).toBeUndefined()
    expect(testWorkerLimit(env, () => '{"ok":false}')).toBeUndefined()
  })
})
