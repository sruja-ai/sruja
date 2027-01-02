// Check the exact index without stashing or touching the contributor's build.
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const execute = promisify(execFile)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const editorInput = /^(src\/|public\/|index\.html$|vite\.config\.|package\.json$|bun\.lock$|\.bun-version$|scripts\/(bundle|editor)-budget\.)/
const team = { VITE_TEAM_DISCUSSION: '1', VITE_DISCUSSION_NOTICES: '1', VITE_VERSION_REVIEW: '1', VITE_DEPENDANTS: '1', VITE_SLACK_NOTIFY: '1' }

async function run(cwd, script, args = [], env = {}) {
  try {
    const { stdout } = await execute(process.execPath, [script, ...args], {
      cwd, env: { ...process.env, BUDGET_BASELINE: '', ...env },
    })
    // Keep successful commits quiet. On failure print the complete report.
    if (script.includes('budget')) console.log(args[0] + ' — ' + stdout.trim().split('\n').filter(line =>
      line.includes('through idle:') || line.includes('to spare') || line.includes(' — '),
    ).join('\n'))
  } catch (error) {
    throw new Error([error.stdout, error.stderr || error.message, script + ' failed. Fix the staged files and retry.'].filter(Boolean).join('\n'))
  }
}

function snapshot(root, name, revision) {
  const dir = join(root, name)
  // Use a private index for the merge base, including during git commit --only.
  const env = revision ? { ...process.env, GIT_INDEX_FILE: join(root, 'base.index') } : process.env
  if (revision) execFileSync('git', ['read-tree', revision], { env })
  execFileSync('git', ['checkout-index', '--all', '--prefix=' + dir + sep], { env })
  symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'junction')
  return dir
}

async function check(root) {
  git('diff', '--cached', '--check')
  const paths = git('diff', '--cached', '--name-only', '--no-renames', '-z').split('\0').filter(Boolean)
  if (!paths.length || paths.every(path => /\.md$/i.test(path))) return
  const staged = snapshot(root, 'staged')
  await run(staged, 'scripts/line-count.mjs')
  await run(staged, 'node_modules/oxlint/bin/oxlint', ['--deny-warnings'])
  if (paths.some(path => path.startsWith('src/'))) {
    await run(staged, 'node_modules/vitest/vitest.mjs', ['run', 'src/source.test.ts', 'src/wording.test.ts'])
  }
  if (!paths.some(path => editorInput.test(path) && !/\.test\./.test(path))) return

  const ref = process.env.SRUJA_BASE || 'origin/main'
  const merge = spawnSync('git', ['merge-base', 'HEAD', ref], { encoding: 'utf8' })
  const base = merge.status === 0 ? snapshot(root, 'base', merge.stdout.trim()) : null
  if (!base) console.warn('Missing merge base for ' + ref + '. Checking absolute sizes only.')
  async function budgets(out, flags) {
    const build = dir => run(dir, 'node_modules/vite/bin/vite.js', ['build', '--outDir', out, '--logLevel', 'error'], flags)
    if (base) await build(base)
    await build(staged)
    await run(staged, 'scripts/bundle-budget.mjs', [out], base ? { BUDGET_BASELINE: join(base, out) } : {})
  }
  console.log('Checking default and team startup sizes…')
  // Vite locks each build root. The browser checks use independent servers.
  await budgets('dist', {})
  await budgets('dist-team', team)
  // Wait for both checks before removing their temporary directories, even on failure.
  const results = await Promise.allSettled([
    run(staged, 'scripts/editor-budget.mjs', ['dist']),
    run(staged, 'scripts/editor-budget.mjs', ['dist-team'], team),
  ])
  for (const result of results) if (result.status === 'rejected') throw result.reason
}

const root = mkdtempSync(join(tmpdir(), 'sruja-commit-'))
try {
  await check(root)
} catch (error) {
  console.error(error.stdout || error.message)
  process.exitCode = 1
} finally {
  rmSync(root, { recursive: true, force: true })
}
