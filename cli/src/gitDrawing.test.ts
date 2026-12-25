import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const main = fileURLToPath(new URL('./main.ts', import.meta.url))
const drawing = (name: string) => JSON.stringify({ version: 1, nodes: [{ id: 'api', type: 'service', name, props: {} }], edges: [] })

it('compares unstaged edits with a local commit and preserves both the index and a renamed file', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'local-review-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd }).toString()
  const diff = (...args: string[]) => spawnSync(process.execPath, [main, 'diff', '--base', ...args], { cwd, encoding: 'utf8' })
  try {
    git('init', '-q')
    const old = 'orders [1].json'
    writeFileSync(join(cwd, old), drawing('Original'))
    git('add', '.')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'base')
    writeFileSync(join(cwd, old), drawing('Edited'))
    const changed = diff('HEAD', old)
    expect(changed.status, changed.stderr).toBe(0)
    expect(changed.stdout).toContain('Edited')
    renameSync(join(cwd, old), join(cwd, 'new.json'))
    const status = git('status', '--porcelain')
    const moved = diff('HEAD', '--json', old, 'new.json')
    expect(moved.status, moved.stderr).toBe(0)
    expect(JSON.parse(moved.stdout)).toMatchObject({ before: { file: 'HEAD:' + old }, after: { file: 'new.json' } })
    expect(diff('HEAD', 'new.json').status).toBe(2)
    expect(diff('HEAD', old).status).toBe(2)
    expect(diff('missing-ref', old, 'new.json').status).toBe(2)
    expect(git('status', '--porcelain')).toBe(status)
    expect(readFileSync(join(cwd, 'new.json'), 'utf8')).toBe(drawing('Edited'))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}, 15000)
