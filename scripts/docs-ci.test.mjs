import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { guidanceRange, scopeOutput } from './docs-ci.mjs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')
const before = 'a'.repeat(40)
const after = 'b'.repeat(40)
const ancestor = 'c'.repeat(40)
const proposal = { pull_request: { base: { sha: before }, head: { sha: after } } }
function classify(diff) {
  return guidanceRange('pull_request', proposal, (...args) => {
    if (args[0] === 'merge-base') return before
    assert.deepEqual(args, ['diff', '--no-renames', '--name-status', '-z', before + '..' + after, '--'])
    return diff
  })
}
const docs = 'A\0docs/testing-tips.md\0M\0CLAUDE.md\0M\0CONTRIBUTING.md\0'

test('PR guidance selection retains unusual file names', () => {
  assert.equal(classify(docs), before + '..' + after)
  for (const path of [
    'README.md', 'src/main.ts', '.github/workflows/ci.yml', '.release-please-manifest.json',
    'package.json', 'scripts/write-schema.ts', 'docs/fixture.md', 'docs/testing-tips.md\n',
  ]) {
    assert.equal(classify(docs + 'M\0' + path + '\0'), '', path)
  }
})

test('the testing tips alone or with other guidance uses lighter checks', () => {
  for (const diff of [
    'M\0docs/testing-tips.md\0',
    'A\0docs/testing-tips.md\0M\0CLAUDE.md\0',
    docs,
  ]) {
    assert.equal(classify(diff), before + '..' + after)
  }
  for (const diff of [
    'M\0docs/testing-tips.md\0M\0src/main.ts\0',
    'D\0docs/testing-tips.md\0',
    'R100\0docs/testing-tips.md\0docs/fixture.md\0',
  ]) {
    assert.equal(classify(diff), '')
  }
})

test('removals, moves, type changes and incomplete comparisons require full checks', () => {
  for (const diff of [
    'D\0CLAUDE.md\0', 'D\0src/main.ts\0A\0CLAUDE.md\0', 'R100\0CLAUDE.md\0CONTRIBUTING.md\0',
    'T\0CLAUDE.md\0', '', docs.slice(0, -1), docs + 'M\0',
  ]) {
    assert.equal(classify(diff), '')
  }
  assert.equal(guidanceRange('pull_request', proposal, () => { throw new Error('missing object') }), '')
})

test('invalid PR endpoints and non-PR events stay full', () => {
  for (const sha of ['0'.repeat(40), null, 'HEAD']) {
    const event = { pull_request: { ...proposal.pull_request, head: { sha } } }
    assert.equal(guidanceRange('pull_request', event, () => docs), '')
  }
  for (const event of ['push', 'merge_group', 'schedule', 'workflow_dispatch', 'unknown']) {
    assert.equal(guidanceRange(event, proposal, () => docs), '')
  }
})

test('only the current PR base as a unique merge base permits guidance checks', () => {
  const event = { pull_request: { base: { sha: before }, head: { sha: after } } }
  for (const result of ['', ancestor, before + '\n' + ancestor]) {
    const calls = []
    assert.equal(guidanceRange('pull_request', event, (...args) => {
      calls.push(args)
      return result
    }), '')
    assert.deepEqual(calls, [['merge-base', '--all', before, after]])
  }
  assert.equal(guidanceRange('pull_request', event, cmd =>
    cmd === 'merge-base' ? before : docs + 'M\0src/main.ts\0'), '')
})

test('retargeting a guidance edit to a base that renamed the guide changes the merged fixture', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'docs-ci-'))
  const env = { PATH: process.env.PATH }
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' })
  function snapshot(message) {
    git('commit', '-qm', message)
    return git('rev-parse', 'HEAD').trim()
  }

  try {
    git('init', '-q')
    git('config', 'user.name', 'CI test')
    git('config', 'user.email', 'ci@example.invalid')
    const guide = 'docs/testing-tips.md'
    const fixture = 'docs/fixture.md'
    mkdirSync(join(cwd, 'docs'))
    writeFileSync(join(cwd, guide), 'original guidance\n')
    git('add', guide)
    const base = snapshot('add guide')
    git('checkout', '-qb', 'proposal')
    writeFileSync(join(cwd, guide), 'updated guidance\n')
    git('add', guide)
    const head = snapshot('edit guide')
    const eventPath = join(cwd, 'event.json')
    const runner = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath }
    assert.equal(scopeOutput(runner, cwd), 'range=\n')
    writeFileSync(eventPath, '{')
    assert.equal(scopeOutput(runner, cwd), 'range=\n')
    writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: base }, head: { sha: head } } }))
    assert.equal(scopeOutput(runner, cwd), `range=${base}..${head}\n`)
    assert.equal(scopeOutput({ ...runner, GITHUB_EVENT_NAME: 'push' }, cwd), 'range=\n')

    function scope(action, sha, changes) {
      const pull_request = { base: { sha }, head: { sha: head } }
      return guidanceRange('pull_request', { action, pull_request, changes }, git)
    }
    for (const action of ['opened', 'reopened', 'synchronize']) {
      assert.equal(scope(action, base), base + '..' + head)
    }
    const metadata = { body: { from: 'old' } }
    assert.equal(scope('edited', base, metadata), base + '..' + head)

    git('checkout', '-qb', 'target', base)
    git('mv', guide, fixture)
    const target = snapshot('use guide as fixture')
    git('merge', '-q', '--no-edit', head)
    assert.equal(git('diff', '--name-only', target, 'HEAD').trim(), fixture)
    assert.equal(git('show', 'HEAD:' + fixture), 'updated guidance\n')
    assert.equal(scope('opened', target), '')
    assert.equal(scope('edited', target, metadata), '')
    assert.equal(scope('edited', target, { base: { sha: { from: base } } }), '')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
const job = name => workflow.split('\n  ' + name + ':\n')[1].split(/\n  [\w-]+:\n/)[0]
const checkSteps = () => job('check').split(/\n      - /).slice(1)
function checkStep(fragment) {
  const step = checkSteps().find(part => part.includes(fragment))
  assert.ok(step, `missing step containing ${fragment}`)
  return step
}

test('only main gets push checks and both PRs and queued changes trigger CI', () => {
  assert.match(workflow, /on:\n  push:\n    branches: \[main\]\n  pull_request:\n    types: [^\n]+\n  merge_group:\n    types: \[checks_requested\]\n  workflow_dispatch:/)
  assert.ok(workflow.includes('group: ${{ github.workflow }}-${{ github.event_name }}-${{ github.ref }}'))
  assert.ok(workflow.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' }}"))
})

test('coverage runs the root tests once and local check still runs tests', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.equal(scripts.check, 'bun run check:build && bun run test')
  assert.doesNotMatch(scripts['check:build'], /bun run test|vitest/)
  assert.match(scripts.coverage, /vitest run --coverage/)
  assert.match(checkStep('id: coverage\n'), /run: bun run coverage$/)
  assert.doesNotMatch(job('server'), /bun run typecheck/)
})

test('only a successful guidance step can export a range', () => {
  const expression = job('scope').match(/^\s*range:\s*\$\{\{(.*?)}}/m)[1]
  assert.equal(expression.replace(/\s/g, ''), "steps.guidance.outcome=='success'&&steps.guidance.outputs.range||''")
})

// The workflow step uses the Ubuntu runner’s Bash shell.
const shellTest = process.platform === 'win32' ? test.skip : test
shellTest('guidance runs the main classifier and discards output on failure', () => {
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
  assert.doesNotMatch(workflow, /^\s*paths(-ignore)?:/m)
  assert.match(workflow, /types: \[opened, synchronize, reopened, edited\]/)
  assert.match(job('conventional-title'), /if: github.event_name == 'pull_request'\n.*\n.*\n    steps:/)
  assert.ok(job('scope').includes('git diff --check "$RANGE" --'))
  assert.ok(job('check').includes('test "${{ needs.scope.outputs.documents }}" = success'))
  assert.ok(job('check').includes('run: bun run lines'))
})

test('a failed or timed-out scope cannot skip verification even if it emitted a range', () => {
  const product = "(needs.scope.result != 'success' || needs.scope.outputs.range == '')"
  const full = "(needs.scope.result != 'success' || (needs.scope.outputs.range == '' && needs.scope.outputs.queue == ''))"
  assert.ok(job('check').includes('FULL: ${{ ' + full.slice(1, -1) + ' }}'))
  assert.ok(job('check').startsWith('    needs: scope\n    if: ${{ !cancelled() }}\n'))
  assert.ok(job('check').includes("DOCS_ONLY: ${{ needs.scope.result == 'success' && needs.scope.outputs.range != '' }}"))
  assert.ok(job('check').includes("if: env.DOCS_ONLY == 'true'\n        run: test"))
  assert.ok(job('server').startsWith('    needs: scope\n    if: ${{ !cancelled() && ' + full + ' }}\n'))
  assert.ok(job('verify-cli').includes("needs.check.result == 'success' && " + full))
  assert.ok(job('coveralls').includes("    if: ${{ !cancelled() && needs.check.result == 'success' && " + product +
    " && github.event_name != 'merge_group' && (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) }}"))
  assert.ok(job('check').includes("if: env.DOCS_ONLY != 'true'\n        run: bun install --frozen-lockfile"))
  assert.match(checkStep('bun run check:build'), /if: env.DOCS_ONLY != 'true'[\s\S]*if \[\[ "\$FULL" == true \]\]; then\s+bun run check:build\s+else\s+bun --bun run vite build/)
  for (const step of ['run: bun install --cwd server --frozen-lockfile',
    'name: Verify the MCP', 'run: bun run budget', 'run: bun run budget:editor', 'name: Record test coverage', 'uses: actions/upload-artifact']) {
    assert.ok(job('check').includes("if: env.FULL == 'true'\n        " + step), step)
  }
})

test('full verification preserves smoke tests, emulator tests and main dependencies', () => {
  assert.ok(job('chromium').startsWith("    needs: browser-walks\n    if: github.event_name != 'pull_request' && github.event_name != 'merge_group'\n"))
  assert.ok(job('browser-walks').startsWith("    if: github.event_name != 'pull_request' && github.event_name != 'merge_group'\n"))
  assert.match(job('browser-walks'), /run: bun run smoke:chromium\n/)
  assert.match(job('browser-walks'), /run: SMOKE_PERF_REPORT=1 bun run smoke:perf/)
  assert.match(job('server'), /emulators:exec/)
  for (const name of ['publish-sites', 'release']) {
    const release = name === 'release'
    const dependencies = 'scope, check, server, chromium' + (release ? ', verify-cli' : '')
    const cli = result => release ? " && needs.verify-cli.result == '" + result + "'" : ''
    const enabled = release ? '' : " && vars.PUBLISH_TO_FIREBASE == '1'"
    const gate = job(name).split('    runs-on:')[0].trim().replace(/\s+/g, ' ')
    assert.equal(gate, 'needs: [' + dependencies + '] if: >- ${{ !cancelled()' +
      " && github.event_name == 'push' && github.ref == 'refs/heads/main'" + enabled +
      " && needs.check.result == 'success' && needs.chromium.result == 'success'" +
      " && ((needs.server.result == 'success'" + cli('success') + ")" +
      " || (needs.scope.result == 'success' && needs.scope.outputs.queue != ''" +
      " && needs.server.result == 'skipped'" + cli('skipped') + ")) }}")
  }
})

// The gate condition must be structurally exactly this: one `if:` line whose
// scalar, optionally wrapped in `${{ }}`, is this expression. Substring
// matching alone let a tightened condition (`&& false`, negation) through.
// The scan below errs strict: a reordered step (if not first) or a quoted
// if value also fails, which is an accepted false positive for spellings
// the workflow never uses.
const gateCondition = "env.FULL == 'true'"
function gateIfValue(step) {
  const lines = step.split('\n')
  const index = lines.findIndex(line => /^\s*(-\s+)?if:/.test(line))
  assert.ok(index >= 0, 'the gate must set an if condition')
  assert.equal(lines.filter((line, i) => i !== index && /^\s*(-\s+)?if:/.test(line)).length, 0,
    'the gate must have exactly one if line')
  const line = lines[index]
  // checkStep strips the `      - ` dash prefix, so sibling keys (name, run)
  // mark the step's key column in the step text. A YAML plain scalar folds
  // across lines, so a more-indented continuation after the if line would
  // silently extend the condition (`&& false`). Only a sibling key at the
  // same indentation or a dedent may follow the if line.
  const nameLine = lines.find(l => /^ *name: /.test(l))
  assert.ok(nameLine, 'the gate must have a name key')
  const siblingIndent = nameLine.length - nameLine.trimStart().length
  // A plain scalar folds over any number of blank lines, so scan past
  // blanks to the first following non-blank line: it must sit at or above
  // the sibling key column, never deeper (`&& false` on a continuation).
  for (let i = index + 1; i < lines.length; i++) {
    const after = lines[i]
    if (after.trim() === '') continue
    assert.ok(after.length - after.trimStart().length <= siblingIndent,
      `the gate if must end on its line, not fold onto a continuation: ${after}`)
    break
  }
  const value = line.replace(/^\s*(-\s+)?if: */, '').trim()
  assert.ok(value && !/^[|>]/.test(value), `the gate if must be a plain scalar on one line, saw: ${value}`)
  const scalar = value.replace(/\s+/g, ' ').replace(/^\$\{\{|\}\}$/g, '').trim()
  assert.equal(scalar, gateCondition, `the gate if must be exactly ${gateCondition}, saw: ${value}`)
}

test('both coverage measurements stay non-blocking behind a required gate', () => {
  for (const id of ['coverage', 'coverageServer']) {
    const coverage = checkStep('id: ' + id + '\n')
    assert.match(coverage, /continue-on-error: true\n/)
  }
  const gate = checkStep('name: Require both coverage gates')
  assert.ok(gate.includes('${{ steps.coverage.outcome }}'))
  assert.ok(gate.includes('${{ steps.coverageServer.outcome }}'))
  assert.doesNotMatch(gate, /^\s*['"]?continue-on-error['"]?\s*:/m, 'the final gate must stay blocking')
  // Explicit keys (`? key`) can hide continue-on-error folded across lines
  // or behind a trailing comment, and a double-quoted key can escape a
  // line break. No key in the gate step is spelled explicitly or quoted,
  // so reject any line headed by `?` or `"` outright. This also rejects
  // inert spellings; tripwire strictness is accepted (see below).
  assert.doesNotMatch(gate, /^ *\?/m, 'no explicit keys in the gate step')
  assert.doesNotMatch(gate, /^ *"/m, 'no quoted keys in the gate step')
  gateIfValue(gate)
})

test('the check job itself cannot become non-blocking', () => {
  // A job-level `continue-on-error: true` would let publish, release and
  // coveralls run on a failed coverage gate. Job keys sit at four-space
  // indent; step keys sit deeper, so only the job level matches.
  assert.doesNotMatch(job('check'), /^ {4}['"]?continue-on-error['"]?\s*:/m)
  // Same rejection class as the gate: an explicit or quoted job key can
  // fold across lines (`? >-` / escaped break) past the one-line anchors.
  assert.doesNotMatch(job('check'), /^ {4}\?/m, 'no explicit keys at the check job level')
  assert.doesNotMatch(job('check'), /^ {4}"/m, 'no quoted keys at the check job level')
})

shellTest('coverage gate fails for every outcome combination except success/success', () => {
  const gate = checkStep('name: Require both coverage gates')
  const script = gate.split(/run: \|\s*\n/)[1]
    .split('\n').map(line => line.replace(/^ {10}/, '')).join('\n')
  for (const root of ['success', 'failure', 'cancelled', 'skipped']) {
    for (const server of ['success', 'failure', 'cancelled', 'skipped']) {
      const expanded = script
        .replaceAll('${{ steps.coverage.outcome }}', root)
        .replaceAll('${{ steps.coverageServer.outcome }}', server)
      const result = spawnSync('bash', ['-c', expanded], { encoding: 'utf8' })
      if (result.error) throw result.error
      assert.equal(result.status, root === 'success' && server === 'success' ? 0 : 1,
        `${root}/${server}: ${result.stdout}${result.stderr}`)
    }
  }
})

shellTest('only the successful main queue run for the pushed SHA can supply tests and coverage', () => {
  const scope = job('scope')
  assert.ok(scope.includes("queue: ${{ steps.queue.outcome == 'success' && steps.queue.outputs.run || '' }}"))
  assert.ok(scope.includes("- id: queue\n        if: github.event_name == 'push' && github.ref == 'refs/heads/main'"))
  assert.ok(job('coveralls').includes("run-id: ${{ needs.scope.result == 'success' && needs.scope.outputs.queue || github.run_id }}"))
  const lookup = scope.split('- id: queue')[1].split('run: |')[1].split('- id: source')[0]
  const run = {
    id: 123, event: 'merge_group', conclusion: 'success', head_sha: after,
    head_repository: { full_name: 'owner/repo' }, head_branch: 'gh-readonly-queue/main/pr-1'
  }
  const root = mkdtempSync(join(tmpdir(), 'queue-ci-'))
  const output = join(root, 'output')
  function trial(runs, status = 0) {
    writeFileSync(output, '')
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', `
      gh() {
        [[ "$2" == "repos/owner/repo/actions/workflows/ci.yml/runs?event=merge_group&head_sha=$GITHUB_SHA&status=success" ]] || return 1
        echo "$RUNS"
        return "$STATUS"
      }
      ${lookup}
    `], { encoding: 'utf8', env: {
      PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_SHA: after,
      GITHUB_REPOSITORY: 'owner/repo', RUNS: JSON.stringify({ workflow_runs: runs }), STATUS: String(status)
    } })
    assert.equal(result.status, status, result.stderr)
    return readFileSync(output, 'utf8').trim()
  }
  try {
    assert.equal(trial([run]), 'run=123')
    assert.equal(trial([]), '')
    assert.equal(trial([run], 1), '')
    for (const mismatch of [
      { head_sha: before }, { event: 'pull_request' }, { conclusion: 'failure' },
      { head_repository: { full_name: 'fork/repo' } }, { head_branch: 'gh-readonly-queue/dev/pr-1' }
    ]) assert.equal(trial([{ ...run, ...mismatch }]), '')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
