import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { countedFiles, ENFORCED_FROM, SIZE_ALLOWED_LABEL, sizeVerdict } from './pr-size.mjs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')
const script = fileURLToPath(new URL('pr-size.mjs', import.meta.url))
const later = '2026-12-25T00:00:00Z'
const earlier = '2026-12-23T22:31:23Z'
const total = (numstat) => countedFiles(numstat).reduce((sum, file) => sum + file.lines, 0)

test('product code, styles, workflows and guides count, largest first', () => {
  const files = countedFiles('3\t1\tsrc/a.ts\0' + '10\t0\tdocs/guide.md\0' + '2\t2\t.github/workflows/ci.yml\0' + '0\t6\tsrc/panels/a.css\0')
  assert.deepEqual(files.map((file) => file.lines), [10, 6, 4, 4])
})

test('tests, browser walks, test helpers and generated files do not count', () => {
  for (const path of [
    'src/a.test.ts', 'src/panels/A.test.tsx', 'scripts/task.test.mjs', 'scripts/smoke-dialog.mjs', 'server/test/shareDb.ts',
    'src/testing/teamService.ts', 'cli/src/testing/custom.ts', 'package-lock.json', 'server/package-lock.json',
    'CHANGELOG.md', '.release-please-manifest.json', 'src/model/schema.json',
    'scripts/phase3-acceptance.mjs', 'scripts/phase4-acceptance.mjs', 'scripts/phase5-acceptance.mjs',
    'scripts/phase4-seed.mjs', 'scripts/perf-seed.mjs', 'server/scripts/smoke.ts', 'src/challenges/solutions.testing.ts',
  ]) assert.equal(total(`900\t1\t${path}\0`), 0, path)
  for (const path of ['src/latest.ts', 'src/testing.ts', 'scripts/task.mjs', 'docs/CHANGELOG.md', 'src/model/block-library.schema.json',
    'src/challenges/solutions.ts', 'scripts/testRunnerExcludes.ts', 'server/scripts/other.ts',
    'src/panels/load.testing.ts', 'scripts/phase6-acceptance.mjs']) {
    assert.equal(total(`900\t1\t${path}\0`), 901, path)
  }
})

test('a pure rename and a binary file count nothing, and an edited rename counts its edits', () => {
  assert.equal(total('0\t0\t\0src/old.ts\0src/new.ts\0'), 0)
  assert.equal(total('-\t-\tdocs/images/a.png\0'), 0)
  assert.deepEqual(countedFiles('4\t2\t\0src/old.ts\0src/new.ts\0' + '1\t0\tsrc/b.ts\0'), [
    { path: 'src/new.ts', lines: 6 }, { path: 'src/b.ts', lines: 1 },
  ])
  assert.equal(total('4\t2\t\0src/old.ts\0src/old.test.ts\0'), 6)
})

test('output that cannot be read is an error, not a small change', () => {
  for (const numstat of ['900\t1\tsrc/a.ts', 'src/a.ts\0', '1\t1\t\0src/old.ts\0']) {
    assert.throws(() => countedFiles(numstat))
  }
  assert.deepEqual(countedFiles(''), [])
})

test('the limits warn above 300 and fail above 400', () => {
  const at = (lines) => sizeVerdict({ lines, labels: [], createdAt: later })
  assert.deepEqual([at(300), at(301), at(400), at(401)].map(({ ok, level }) => [ok, level]), [
    [true, null], [true, 'warning'], [true, 'warning'], [false, 'error'],
  ])
})

test('only the exact label or an earlier opening date lets a larger change pass', () => {
  const large = (labels, createdAt) => sizeVerdict({ lines: 2000, labels, createdAt }).ok
  assert.equal(large([SIZE_ALLOWED_LABEL], later), true)
  assert.equal(large(['enhancement', 'size: Allowed'], later), false)
  assert.equal(large([], earlier), true)
  assert.equal(large([], ENFORCED_FROM), false)
  assert.equal(large([], undefined), false)
})

test('the script counts only what the branch changed since it left main', () => {
  const repo = mkdtempSync(join(tmpdir(), 'pr-size-'))
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  const commit = () => {
    git('add', '-A')
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'change')
    return git('rev-parse', 'HEAD')
  }
  const lines = (count, word) => Array.from({ length: count }, (_, n) => `${word} ${n}\n`).join('')
  const run = (base, head, labels = []) => {
    const event = join(repo, '.git', 'event.json')
    writeFileSync(event, JSON.stringify({
      pull_request: { base: { sha: base }, head: { sha: head }, labels: labels.map((name) => ({ name })), created_at: later },
    }))
    return spawnSync(process.execPath, [script], { cwd: repo, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: event } })
  }
  try {
    git('init', '-q', '-b', 'main')
    mkdirSync(join(repo, 'src'))
    writeFileSync(join(repo, 'src/old.ts'), lines(600, 'kept'))
    commit()
    git('switch', '-qc', 'topic')
    renameSync(join(repo, 'src/old.ts'), join(repo, 'src/new.ts'))
    writeFileSync(join(repo, 'src/a.ts'), lines(50, 'added'))
    writeFileSync(join(repo, 'src/a.test.ts'), lines(900, 'tested'))
    const small = commit()
    git('switch', '-q', 'main')
    writeFileSync(join(repo, 'src/elsewhere.ts'), lines(700, 'main'))
    const base = commit()

    const passed = run(base, small)
    assert.equal(passed.status, 0, passed.stderr)
    assert.match(passed.stdout, /^50 changed lines/m)

    git('switch', '-q', 'topic')
    writeFileSync(join(repo, 'src/b.ts'), lines(400, 'more'))
    const large = commit()
    const failed = run(base, large)
    assert.equal(failed.status, 1)
    assert.match(failed.stdout, /^::error title=Pull request size::450 changed lines/m)
    assert.equal(run(base, large, [SIZE_ALLOWED_LABEL]).status, 0)
    assert.notEqual(run(base, 'f'.repeat(40)).status, 0, 'a commit that is not there fails')

    // At the limit, a line in an acceptance walk changes nothing and one more product line fails.
    git('switch', '-qc', 'edge', small)
    writeFileSync(join(repo, 'src/b.ts'), lines(350, 'more'))
    mkdirSync(join(repo, 'scripts'))
    writeFileSync(join(repo, 'scripts/phase4-acceptance.mjs'), lines(1, 'asserted'))
    const atLimit = run(base, commit())
    assert.equal(atLimit.status, 0)
    assert.match(atLimit.stdout, /^::warning title=Pull request size::400 changed lines/m)
    writeFileSync(join(repo, 'src/b.ts'), lines(351, 'more'))
    const overLimit = run(base, commit())
    assert.equal(overLimit.status, 1)
    assert.match(overLimit.stdout, /^::error title=Pull request size::401 changed lines/m)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('the workflow hears label changes, reads only, and takes the limit from main', () => {
  const workflow = readFileSync(new URL('../.github/workflows/pr-size.yml', import.meta.url), 'utf8')
  assert.match(workflow, /^    types: \[opened, synchronize, reopened, labeled, unlabeled\]\n/m)
  assert.match(workflow, /^permissions:\n  contents: read\n\n/m)
  assert.match(workflow, /git show refs\/remotes\/origin\/main:scripts\/pr-size\.mjs/)
  assert.doesNotMatch(workflow, /pull_request_target|continue-on-error|secrets\.|: write/)
})
