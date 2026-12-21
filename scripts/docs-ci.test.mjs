import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { guidanceRange } from './docs-ci.mjs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')
const before = 'a'.repeat(40)
const after = 'b'.repeat(40)
const ancestor = 'c'.repeat(40)
const push = { ref: 'refs/heads/task/399-docs-ci', before, after }
const docs = 'M\0docs/team-workflow.md\0A\0docs/reviewer-rules.md\0M\0CLAUDE.md\0M\0CONTRIBUTING.md\0'

test('task pushes compare both endpoints and retain unusual file names', () => {
  assert.equal(guidanceRange('push', push, (...args) => {
    assert.deepEqual(args, ['diff', '--no-renames', '--name-status', '-z', before + '..' + after, '--'])
    return docs
  }), before + '..' + after)
  for (const path of [
    'README.md', 'src/main.ts', '.github/workflows/ci.yml', '.release-please-manifest.json',
    'package.json', 'scripts/write-schema.ts', 'docs/fixture.md', 'docs/team-workflow.md\n',
  ]) {
    assert.equal(guidanceRange('push', push, () => docs + 'M\0' + path + '\0'), '', path)
  }
})

test('removals, moves, type changes and incomplete comparisons require full checks', () => {
  for (const diff of [
    'D\0CLAUDE.md\0', 'D\0src/main.ts\0A\0CLAUDE.md\0', 'R100\0CLAUDE.md\0CONTRIBUTING.md\0',
    'T\0CLAUDE.md\0', '', docs.slice(0, -1), docs + 'M\0',
  ]) {
    assert.equal(guidanceRange('push', push, () => diff), '')
  }
  assert.equal(guidanceRange('push', push, () => { throw new Error('missing object') }), '')
})

test('main, tags, team branches, new branches, forced pushes and non-branch events stay full', () => {
  for (const change of [
    { ref: 'refs/heads/main' }, { ref: 'refs/tags/v1' }, { ref: 'refs/heads/team/delivery' },
    { created: true }, { before: '0'.repeat(40) }, { forced: true }, { deleted: true }, { after: null },
  ]) {
    assert.equal(guidanceRange('push', { ...push, ...change }, () => docs), '')
  }
  for (const event of ['schedule', 'workflow_dispatch', 'unknown']) {
    assert.equal(guidanceRange(event, push, () => docs), '')
  }
})

test('metadata edits and retargets recompute the full PR against the current base', () => {
  const pr = { base: { sha: before }, head: { sha: after } }
  for (const action of ['opened', 'reopened', 'synchronize', 'edited']) {
    const event = { action, pull_request: pr, changes: { body: { from: 'old' } } }
    const compare = (...args) => {
      if (args[0] === 'merge-base') {
        assert.deepEqual(args, ['merge-base', '--all', before, after])
        return ancestor + '\n'
      }
      assert.equal(args[4], ancestor + '..' + after)
      return docs
    }
    assert.equal(guidanceRange('pull_request', event, compare), ancestor + '..' + after)
    assert.equal(guidanceRange('pull_request', event, cmd =>
      cmd === 'merge-base' ? ancestor : docs + 'M\0src/main.ts\0'), '')
  }
  const changed = { action: 'edited', pull_request: { ...pr, base: { sha: ancestor } } }
  const calls = []
  assert.equal(guidanceRange('pull_request', changed, (...args) => {
    calls.push(args)
    return args[0] === 'merge-base' ? before : 'M\0server/index.ts\0'
  }), '')
  assert.deepEqual(calls[0], ['merge-base', '--all', ancestor, after])
  assert.equal(calls[1][4], before + '..' + after)
  assert.equal(guidanceRange('pull_request', changed, () => before + '\n' + ancestor), '')
})

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
const job = name => workflow.split('\n  ' + name + ':\n')[1].split(/\n  [\w-]+:\n/)[0]

test('only a successful guidance step can export a range', () => {
  const expression = job('scope').match(/^\s*range:\s*\$\{\{(.*?)}}/m)[1]
  assert.equal(expression.replace(/\s/g, ''), "steps.guidance.outcome=='success'&&steps.guidance.outputs.range||''")
})

test('guidance runs the main classifier and discards output on failure', () => {
  const guidance = job('scope').split(/- id: guidance\s*\n/)[1].split(/\n\s*- id:/)[0]
  const command = guidance.split(/run: \|\s*\n/)[1]
  const root = mkdtempSync(join(tmpdir(), 'docs-ci-'))
  const cwd = join(root, 'checkout')
  const output = join(root, 'output')
  const classifier = join(cwd, 'scripts/docs-ci.mjs')
  const env = { PATH: process.env.PATH, RUNNER_TEMP: root, GITHUB_OUTPUT: output }
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  function runGuidance() {
    writeFileSync(output, '')
    const result = spawnSync('bash', ['-e', '-c', command], {
      cwd, env, encoding: 'utf8',
    })
    if (result.error) throw result.error
    return { ...result, outputText: readFileSync(output, 'utf8') }
  }

  try {
    mkdirSync(join(cwd, 'scripts'), { recursive: true })
    git('init', '-q')
    const main = 'refs/remotes/origin/main'
    git('update-ref', main, git('write-tree'))
    const proposed = "process.stdout.write('range=proposed\\n')"
    writeFileSync(classifier, proposed)
    const bootstrap = runGuidance()
    assert.notEqual(bootstrap.status, 0)
    assert.equal(bootstrap.outputText, '')

    for (const exitCode of [0, 7]) {
      writeFileSync(classifier, `
        process.stdout.write('range=${before}..${after}\\n')
        process.exitCode = ${exitCode}
      `)
      git('add', 'scripts/docs-ci.mjs')
      git('update-ref', main, git('write-tree'))
      writeFileSync(classifier, proposed)
      const result = runGuidance()
      assert.equal(result.status, exitCode, result.stderr)
      assert.equal(result.outputText, exitCode ? '' : `range=${before}..${after}\n`)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('required gates remain visible on guidance and edited PRs', () => {
  assert.doesNotMatch(workflow, /^\s*(paths|branches)(-ignore)?:/m)
  assert.match(workflow, /types: \[opened, synchronize, reopened, edited\]/)
  assert.match(job('conventional-title'), /if: github.event_name == 'pull_request'\n.*\n.*\n    steps:/)
  assert.ok(job('scope').includes('git diff --check "$RANGE" --'))
  assert.ok(job('check').includes('test "${{ needs.scope.outputs.documents }}" = success'))
  assert.ok(job('check').includes('- run: npm run lines'))
})

test('a failed or timed-out scope cannot skip verification even if it emitted a range', () => {
  const full = "(needs.scope.result != 'success' || needs.scope.outputs.range == '')"
  assert.ok(job('check').startsWith('    needs: scope\n    if: ${{ !cancelled() }}\n'))
  assert.ok(job('check').includes("DOCS_ONLY: ${{ needs.scope.result == 'success' && needs.scope.outputs.range != '' }}"))
  assert.ok(job('check').includes("if: env.DOCS_ONLY == 'true'\n        run: test"))
  for (const name of ['server', 'chromium']) {
    assert.ok(job(name).startsWith('    needs: scope\n    if: ${{ !cancelled() && ' + full + ' }}\n'), name)
  }
  assert.ok(job('coveralls').includes("    if: ${{ !cancelled() && needs.check.result == 'success' && " + full +
    " && (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) }}"))
  for (const step of ['run: npm ci ', 'run: npm ci --prefix server', 'run: npm run check',
    'name: Verify the MCP', 'run: npm run budget', 'name: Record test coverage', 'uses: actions/upload-artifact']) {
    assert.ok(job('check').includes("if: env.DOCS_ONLY != 'true'\n        " + step), step)
  }
})

test('full verification preserves smoke tests, emulator tests and main dependencies', () => {
  assert.match(job('chromium'), /npm run smoke:perf/)
  assert.match(job('server'), /emulators:exec/)
  for (const name of ['publish', 'release']) {
    assert.ok(job(name).startsWith("    needs: [check, server, chromium]\n    if: github.event_name == 'push' && github.ref == 'refs/heads/main'"))
  }
})
