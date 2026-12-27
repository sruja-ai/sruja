import { execFileSync, spawnSync } from 'node:child_process'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ask } from './ask.mjs'

vi.mock('node:child_process', () => ({ spawnSync: vi.fn(), execFileSync: vi.fn() }))

beforeEach(() => {
  vi.stubEnv('ORCA_AGENT_SESSION_ID', 'caller')
  spawnSync.mockImplementation((_, args) => {
    const results = {
      'worker-show': { workspace: 'child' },
      show: { worktree: { id: args[3] === 'active' ? 'caller' : 'child', repoId: 'repo', parentWorktreeId: 'caller', isMainWorktree: false } },
      installed: { agents: [{ id: 'claude', default: true }, { id: 'codex' }, { id: 'opencode2' }] },
      list: { agents: [{ orcaSessionId: 'caller', agent: 'claude' }] },
      models: { models: [{ id: 'example' }] },
    }
    if (args[1] === 'models' && args.includes('opencode2')) {
      return { status: 1, stdout: JSON.stringify({ error: { code: 'capability_unsupported' } }) }
    }
    return { status: 0, stdout: JSON.stringify({ ok: true, result: results[args[1]] }) }
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it('skips the calling agent and sends the question as literal input', () => {
  const question = 'Why did `npm test` fail?\n$(example)'
  ask([question])
  const [, args, options] = execFileSync.mock.calls[0]
  expect(args).toContain('codex')
  expect(args).not.toContain(question)
  expect(options.input.endsWith(question)).toBe(true)
})

it('requires an explicit choice outside an identified chat', () => {
  vi.stubEnv('ORCA_AGENT_SESSION_ID', '')
  expect(() => ask(['question'])).toThrow(/Specify an agent/)
  expect(execFileSync).not.toHaveBeenCalled()
})

it('previews OpenCode without starting it', () => {
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  ask(['opencode', 'question', '--dry-run'])
  expect(JSON.parse(output.mock.calls[0][0]).args).toContain('opencode2')
  expect(execFileSync).not.toHaveBeenCalled()
})

it.each(['opencode', 'claude'])('rejects an unsupported model for %s before launch', agent => {
  expect(() => ask([agent, 'question', '--model', 'unknown'])).toThrow(/model/)
  expect(execFileSync).not.toHaveBeenCalled()
})

it('passes a supported model and never retries a failed launch', () => {
  execFileSync.mockImplementationOnce(() => { throw new Error('timeout') })
  expect(() => ask(['codex', 'question', '--model', 'example'])).toThrow('timeout')
  expect(execFileSync).toHaveBeenCalledTimes(1)
  expect(execFileSync.mock.calls[0][1]).toContain('example')
})

it('addresses follow-ups to the original dispatch', () => {
  ask(['--follow-up', 'dispatch:abc', 'question'])
  expect(execFileSync.mock.calls[0][1].slice(0, 4)).toEqual(['orchestration', 'send', '--to', 'dispatch:abc'])
  expect(spawnSync.mock.calls[0][1]).toContain('abc')
})

it('creates distinct child worktrees even for identical questions', () => {
  ask(['claude', 'question'])
  ask(['claude', 'question'])
  const names = execFileSync.mock.calls.map(([, args]) => {
    expect(args[args.indexOf('--worktree') + 1]).toBe('new-child')
    expect(args).toContain('--name')
    return args[args.indexOf('--name') + 1]
  })
  expect(names[0]).not.toBe(names[1])
})

it.each([
  { id: 'sibling', repoId: 'repo', parentWorktreeId: 'different', isMainWorktree: false },
  { id: 'root', repoId: 'repo', isMainWorktree: true },
  { id: 'caller', repoId: 'repo', isMainWorktree: false },
  { id: 'other', repoId: 'elsewhere', isMainWorktree: false },
  { id: 'unknown', repoId: 'repo' },
])('blocks a follow-up to $id', target => {
  const reply = result => ({ status: 0, stdout: JSON.stringify({ ok: true, result }) })
  spawnSync.mockReturnValueOnce(reply({ workspace: target.id }))
    .mockReturnValueOnce(reply({ worktree: { id: 'caller', repoId: 'repo' } }))
    .mockReturnValueOnce(reply({ worktree: { parentWorktreeId: 'caller', ...target } }))
  expect(() => ask(['--follow-up', 'abc', 'question'])).toThrow(/separate worktree/)
  expect(execFileSync).not.toHaveBeenCalled()
})
