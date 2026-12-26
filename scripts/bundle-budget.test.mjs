import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'

const script = fileURLToPath(new URL('./bundle-budget.mjs', import.meta.url))

// A repeatable stream that gzip stores without compression at these sizes.
let seed = 42
const bytes = Buffer.from(Array.from({ length: 6000 }, () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed >>> 24
}))

function build(dir, sizes = {}) {
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), 'index-test.js shared-test.js')
  for (const name of ['index', 'shared', 'elk.bundled']) {
    writeFileSync(join(dir, 'assets', name + '-test.js'), bytes.subarray(0, sizes[name] ?? 4000))
  }
}

it('limits growth per startup chunk and ignores growth in lazy code', () => {
  const root = mkdtempSync(join(tmpdir(), 'bundle-budget-'))
  const base = join(root, 'base')
  const check = (baseline) => spawnSync(process.execPath, [script, root], {
    encoding: 'utf8', env: { ...process.env, BUDGET_BASELINE: baseline },
  })
  try {
    build(base)
    expect(gzipSync(bytes.subarray(0, 5024)).length - gzipSync(bytes.subarray(0, 4000)).length).toBe(1024)
    build(root, { index: 5024, shared: 5024, 'elk.bundled': 6000 })
    expect(check(base).status).toBe(0)
    for (const name of ['index', 'shared']) {
      build(root, { [name]: 5025 })
      expect(check('').status).toBe(0)
      const result = check(base)
      expect(result.status).toBe(1)
      expect(result.stdout).toMatch(/gzip growth.*1 B OVER/)
    }
    expect(check(join(root, 'missing')).status).toBe(1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// The lookup step's shell, as the Ubuntu runner runs it (Bash, -e and pipefail), on a shallow checkout
// of a small history with a stand-in for gh: it answers the runs of main newest first, and the
// artifacts of a run only where the test says one was kept.
const shellTest = process.platform === 'win32' ? test.skip : test
shellTest('the lookup takes the newest run of main at or before the base that kept the sizes', () => {
  const command = step('id: main-budget').split(/run: \|\s*\n/)[1]
  const root = mkdtempSync(join(tmpdir(), 'bundle-budget-lookup-'))
  const bin = join(root, 'bin')
  const work = join(root, 'work')
  const checkout = join(root, 'checkout')
  const output = join(root, 'output')
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: root, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' }
  const gitIn = (cwd, env) => (...args) => execFileSync('git', ['-q', '-c', 'user.name=CI test', '-c', 'user.email=ci@example.invalid', ...args], { cwd, env, encoding: 'utf8' }).trim()

  try {
    const git = gitIn(work, env)
    mkdirSync(bin)
    mkdirSync(work)
    git('init', '-b', 'main', work)
    const sha = []
    for (const n of [1, 2, 3, 4, 5]) {
      writeFileSync(join(work, `${n}.txt`), `${n}\n`)
      git('add', '.')
      git('commit', '-m', `commit ${n}`)
      sha.push(git('rev-parse', 'HEAD'))
    }
    // The checkout the check job makes: two commits deep, so HEAD^1 is the base (commit 4).
    execFileSync('git', ['clone', '-q', '--depth', '2', `file://${work}`, checkout], { env, encoding: 'utf8' })
    const head = gitIn(checkout, env)('rev-parse', 'HEAD')
    assert.equal(head, sha[4])
    assert.equal(gitIn(checkout, env)('rev-parse', 'HEAD^1'), sha[3])

    writeFileSync(join(bin, 'gh'), `#!/bin/bash
if [[ "$1" == run ]]; then printf '%s\\n' "$RUNS"; exit 0; fi
id="\${2##*/}"; id="\${id%/artifacts}"
if [[ "$id" == "$FAILS" ]]; then echo "HTTP 502: Bad Gateway" >&2; exit 1; fi
if [[ "$id" == "$KEEPS" ]]; then echo 555; else echo; fi
`)
    // A stand-in for gh must be found before the real one, and must run.
    chmodSync(join(bin, 'gh'), 0o755)
    const runner = { ...env, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'example/example' }
    const runs = `90:${sha[4]}\n80:${sha[3]}\n70:${sha[2]}\n60:${sha[1]}`
    function lookup(settings) {
      writeFileSync(output, '')
      const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', command], { cwd: checkout, env: { ...runner, ...settings }, encoding: 'utf8' })
      if (result.error) throw result.error
      return { ...result, outputText: readFileSync(output, 'utf8') }
    }

    // Commit 5 came after the base, and main's runs of the base and of commit 5 kept nothing.
    const found = lookup({ RUNS: runs, KEEPS: '70' })
    assert.equal(found.status, 0, found.stderr)
    assert.equal(found.outputText, 'artifact=555\nbehind=1\n')
    assert.match(found.stdout, new RegExp(`^Main kept its startup sizes at ${sha[2]}, 1 commit\\(s\\) before the base ${sha[3]} \\(run 70\\)\\.$`, 'm'))

    // Nothing kept anywhere: nothing is fetched, and the step still passes.
    const none = lookup({ RUNS: runs, KEEPS: '' })
    assert.equal(none.status, 0, none.stderr)
    assert.equal(none.outputText, '')

    // The API failing on the way is the step's failure, which the workflow tolerates; nothing half-found is left.
    const failing = lookup({ RUNS: runs, KEEPS: '70', FAILS: '80' })
    assert.notEqual(failing.status, 0)
    assert.equal(failing.outputText, '')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
