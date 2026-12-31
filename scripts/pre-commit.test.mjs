import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const hook = fileURLToPath(new URL('./pre-commit.mjs', import.meta.url))

it('checks the index even for partial commits, and skips builds for docs', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'sruja-hook-'))
  const git = (...args) => execFileSync('git', args, { cwd })
  const check = () => spawnSync(process.execPath, [hook], { cwd, encoding: 'utf8' })
  try {
    git('init', '-q')
    writeFileSync(join(cwd, 'a file.md'), 'docs\n')
    git('add', '.')
    expect(check().status).toBe(0)
    mkdirSync(join(cwd, 'scripts'))
    mkdirSync(join(cwd, 'server/src'), { recursive: true })
    mkdirSync(join(cwd, 'src'))
    writeFileSync(join(cwd, 'src/a.ts'), '// source\n')
    copyFileSync(new URL('./line-count.mjs', import.meta.url), join(cwd, 'scripts/line-count.mjs'))
    writeFileSync(join(cwd, 'scripts/line-count-baseline.json'), '[]')
    const source = join(cwd, 'server/src/a file.ts')
    writeFileSync(source, '// staged\n'.repeat(401))
    git('add', '.')
    writeFileSync(source, '// unstaged\n')
    const result = check()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('server/src/a file.ts  NEW OVERSHOOT')
    git('add', 'server/src/a file.ts')
    writeFileSync(join(cwd, 'a file.md'), 'trailing space \n')
    git('add', 'a file.md')
    expect(check().stderr).toContain('trailing whitespace')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
