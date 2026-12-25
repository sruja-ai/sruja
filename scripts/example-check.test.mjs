import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')
const example = fileURLToPath(new URL('../docs/architecture-check.example.yml', import.meta.url))
const shown = (name) => name.replace(/\r/g, '\\r').replace(/\n/g, '\\n')
const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`

// The compare step as shipped in the example workflow, with the tool commit it pins.
function compareStep() {
  const lines = readFileSync(example, 'utf8').split('\n')
  const stepAt = lines.findIndex((line) => /^\s*- name: Compare the changed diagram files\s*$/.test(line))
  assert.notEqual(stepAt, -1, 'the example has the compare step')
  const runAt = lines.findIndex((line, at) => at > stepAt && /^\s*run:\s*\|\s*$/.test(line))
  assert.notEqual(runAt, -1, 'the compare step has a run: | block')
  const parent = lines[runAt].search(/\S/)
  const body = []
  let indent = null
  for (let at = runAt + 1; at < lines.length; at++) {
    const line = lines[at]
    if (line.trim() === '') {
      body.push('')
      continue
    }
    const spaces = line.search(/\S/)
    if (spaces <= parent) break
    if (indent === null) indent = spaces
    assert.ok(spaces >= indent, 'the compare step block stays indented')
    body.push(line.slice(indent))
  }
  const run = body.join('\n')
  assert.ok(run.includes('TOOL_COMMIT='), 'the compare step pins the tool commit')
  assert.ok(!run.includes('${{'), 'the compare step takes no expression in its script')
  return { run, commit: run.match(/TOOL_COMMIT=([0-9a-f]{40})/)[1] }
}

const diagram = (name) => JSON.stringify({
  version: 1,
  nodes: [
    { id: 'user1', type: 'user', name: 'Customer', props: {} },
    { id: 'svc1', type: 'service', name, props: {} },
  ],
  edges: [{ id: 'e1', from: 'user1', to: 'svc1', props: { call: 'sync', interaction: 'uses', timeoutMs: null, retries: 0, circuitBreaker: false } }],
  layout: { user1: { x: 40, y: 180, w: 200, h: 64 }, svc1: { x: 320, y: 180, w: 200, h: 64 } },
}, null, 2)

const bundle = (name) => JSON.stringify({
  version: 1,
  diagrams: [
    { name: 'api', model: JSON.parse(diagram(name)) },
    { name: 'other', model: JSON.parse(diagram('Other API')) },
  ],
})

const runTest = process.env.EXAMPLE_CHECK === '1' ? test : test.skip
runTest('the example architecture check compares changed diagrams in another repository', () => {
  const { run: compare, commit } = compareStep()
  const workspace = mkdtempSync(join(tmpdir(), 'example-check-'))
  const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
  const realNode = spawnSync('sh', ['-c', 'command -v node'], { encoding: 'utf8' }).stdout.trim()

  const git = (cwd, ...args) => {
    const done = spawnSync('git', args, { cwd, encoding: 'utf8' })
    assert.equal(done.status, 0, `git ${args.join(' ')} failed: ${done.stderr}`)
    return done.stdout.trim()
  }
  const write = (dir, file, text) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  const commitAll = (dir, message = 'change') => {
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', message)
  }
  const newRepo = (files) => {
    const dir = mkdtempSync(join(workspace, 'repo-'))
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 'example@example.invalid')
    git(dir, 'config', 'user.name', 'Example check')
    write(dir, '.github/workflows/architecture-check.yml', 'name: Architecture check\n')
    for (const [file, text] of Object.entries(files)) write(dir, file, text)
    commitAll(dir, 'base')
    git(dir, 'update-ref', 'refs/remotes/origin/main', git(dir, 'rev-parse', 'HEAD'))
    git(dir, 'checkout', '-q', '-b', 'pr')
    return dir
  }
  const run = (dir, extra = {}) => {
    const runner = mkdtempSync(join(workspace, 'run-'))
    const script = join(runner, 'compare.sh')
    writeFileSync(script, compare)
    const temp = join(runner, 'temp')
    mkdirSync(temp)
    const jobSummary = join(runner, 'job-summary.md')
    writeFileSync(jobSummary, '')
    const env = { ...process.env, BASE_REF: 'main', RUNNER_TEMP: temp, GITHUB_STEP_SUMMARY: jobSummary, ...extra }
    const step = spawnSync('bash', ['-e', script], { cwd: dir, env, encoding: 'utf8' })
    const summary = join(temp, 'architecture-summary.md')
    assert.ok(existsSync(summary), 'the compare step writes the summary')
    appendFileSync(jobSummary, readFileSync(summary))
    return { status: step.status, log: step.stdout + step.stderr, summary: readFileSync(jobSummary, 'utf8') }
  }
  const fakeTool = (name, script) => {
    const bin = mkdtempSync(join(workspace, 'bin-'))
    writeFileSync(join(bin, name), script, { mode: 0o755 })
    return { PATH: `${bin}:${process.env.PATH}` }
  }

  try {
    // A changed diagram is compared and shown in the summary, and the step passes.
    {
      const dir = newRepo({ 'diagram.json': diagram('Orders API') })
      write(dir, 'diagram.json', diagram('Orders API v2'))
      commitAll(dir)
      const result = run(dir)
      assert.equal(result.status, 0, result.log)
      assert.match(result.summary, /## `diagram\.json`/)
      assert.match(result.summary, /  Orders API → Orders API v2/)
    }
    // A package.json-only change passes, lists the skipped file and says there was nothing to compare.
    {
      const dir = newRepo({ 'package.json': '{"name":"app"}\n', 'diagram.json': diagram('Orders API') })
      write(dir, 'package.json', '{"name":"app","version":"1.0.1"}\n')
      commitAll(dir)
      const result = run(dir)
      assert.equal(result.status, 0, result.log)
      assert.match(result.summary, /- `package\.json` holds no diagram; skipped\./)
      assert.match(result.summary, /No diagram files changed; nothing to compare\./)
    }
    // Added, removed and renamed diagrams keep their lines; hostile names stay on one safe code span.
    {
      const removed = 'remove `me` "now"\nold.json'
      const renamedOld = 'rename "old" `one`.json'
      const renamedNew = '-rename `new` "two"\nname.json'
      const added = '-added `file` "three"\nnew.json'
      const big = JSON.stringify({
        version: 1,
        nodes: [1, 2, 3, 4, 5].map((n) => ({ id: `n${n}`, type: 'service', name: `Service ${n}`, props: {} })),
        edges: [1, 2, 3, 4].map((n) => ({ id: `e${n}`, from: `n${n}`, to: `n${n + 1}`, props: { interaction: 'uses' } })),
      })
      const tiny = JSON.stringify({ version: 1, nodes: [{ id: 'only', type: 'service', name: 'Only', props: {} }], edges: [] })
      const dir = newRepo({ 'diagram.json': diagram('Orders API'), [removed]: big, [renamedOld]: diagram('Orders API') })
      write(dir, 'diagram.json', diagram('Orders API v2'))
      rmSync(join(dir, removed))
      renameSync(join(dir, renamedOld), join(dir, renamedNew))
      write(dir, added, tiny)
      commitAll(dir)
      const result = run(dir)
      assert.equal(result.status, 0, result.log)
      assert.match(result.summary, /Orders API → Orders API v2/)
      const said = result.summary.split('\n')
      assert.ok(said.some((line) => line.includes(shown(removed)) && line.includes('was removed on this branch')))
      assert.ok(said.some((line) => line.includes(shown(added)) && line.includes('is new on this branch')))
      assert.ok(result.summary.includes(`## \`\`${shown(renamedNew)}\`\``), 'the renamed file is shown safely')
      assert.ok(result.summary.includes('  nothing changed'), 'the renamed file is compared')
      assert.ok(!result.summary.includes('\n## name.json'), 'a line break in a name cannot make a heading')
      assert.ok(!said.some((line) => line.includes(shown(renamedOld)) && line.includes('was removed')), 'a rename is not a removal')
    }
    // Errors are reported only for a file that held a diagram, and the remaining files are still compared.
    {
      const dir = newRepo({
        'invalid.json': diagram('Invalid'),
        'stripped.json': diagram('Stripped'),
        'changed.json': diagram('Orders API'),
        'plain.json': '{"name":"app"}\n',
        'bytes.json': diagram('Bytes'),
        'locked.json': diagram('Locked'),
      })
      write(dir, 'invalid.json', '{ not json\n')
      write(dir, 'stripped.json', '{"name":"metadata"}\n')
      write(dir, 'changed.json', diagram('Orders API v2'))
      write(dir, 'plain.json', '{"name":"app","version":"2"}\n')
      write(dir, 'bytes.json', Buffer.concat([Buffer.from('{"nodes":[],"note":"'), Buffer.from([0xff]), Buffer.from('"}')]))
      write(dir, 'locked.json', diagram('Locked v2'))
      commitAll(dir)
      chmodSync(join(dir, 'locked.json'), 0o000)
      const result = run(dir)
      chmodSync(join(dir, 'locked.json'), 0o644)
      assert.equal(result.status, 1, result.log)
      assert.match(result.summary, /Error: `invalid\.json` held a diagram on the base branch but is not valid JSON; it could not be compared\./)
      assert.match(result.summary, /Error: `stripped\.json` held a diagram on the base branch but no longer reads as one; it could not be compared\./)
      assert.match(result.summary, /Error: `locked\.json` held a diagram on the base branch but could not be read; it could not be compared\./)
      assert.match(result.summary, /Error: `bytes\.json` held a diagram on the base branch but could not be read; it could not be compared\./)
      assert.match(result.summary, /- `plain\.json` holds no diagram; skipped\./)
      assert.match(result.summary, /## `changed\.json`/)
      assert.match(result.summary, /  Orders API → Orders API v2/)
      assert.ok(!result.summary.includes('No diagram files changed'), 'errors are not nothing-to-compare')
      assert.match(result.log, /4 changed file\(s\) could not be compared\./)
    }
    // A file without a diagram on the base branch is skipped with its reason, even when it is not valid JSON.
    {
      const comments = (value) => `// keep ${value}\n{"compilerOptions":{"strict":${value}}}\n`
      const dir = newRepo({
        'tsconfig.json': comments('true'),
        'plain-to-broken.json': '{"name":"before"}\n',
        'repaired.json': '{ broken\n',
        'removed.json': JSON.stringify({ name: 'removed', version: '1.0.0', dependencies: { one: '1.0.0', two: '2.0.0' }, scripts: { test: 'node --test' } }),
        'become-diagram.json': '{"name":"before"}\n',
      })
      write(dir, 'tsconfig.json', comments('false'))
      write(dir, 'plain-to-broken.json', '{"name":oops}\n')
      write(dir, 'repaired.json', diagram('Repaired API'))
      rmSync(join(dir, 'removed.json'))
      write(dir, 'become-diagram.json', diagram('Now drawn'))
      write(dir, 'added-commented.json', comments('null'))
      write(dir, 'added-plain.json', '{"name":"plain"}\n')
      write(dir, 'new-diagram.json', diagram('Added API'))
      commitAll(dir)
      const result = run(dir)
      assert.equal(result.status, 0, result.log)
      const said = result.summary.split('\n')
      assert.ok(!result.summary.includes('Error:'), 'a file without a diagram does not fail the check')
      assert.match(result.summary, /- `tsconfig\.json` is not valid JSON; skipped\./)
      assert.match(result.summary, /- `added-commented\.json` is not valid JSON; skipped\./)
      assert.match(result.summary, /- `plain-to-broken\.json` is not valid JSON; skipped\./)
      assert.match(result.summary, /- `added-plain\.json` holds no diagram; skipped\./)
      assert.match(result.summary, /- `removed\.json` held no diagram; skipped\./)
      assert.match(result.summary, /- `repaired\.json` has a diagram now, but there is no readable earlier version on the base branch to compare with\./)
      assert.match(result.summary, /- `become-diagram\.json` is new as a diagram on this branch; nothing to compare it against yet\./)
      assert.match(result.summary, /- `new-diagram\.json` is new on this branch; nothing to compare it against yet\./)
      assert.ok(!said.some((line) => (line.includes('added-commented.json') || line.includes('added-plain.json')) && line.includes('is new on this branch')), 'a new non-diagram does not read as a new diagram')
      assert.ok(!result.summary.includes('No diagram files changed'), 'an added diagram is a change')
    }
    // JSON from other tools and a repaired diagram with a bad shape are not errors.
    {
      const dir = newRepo({
        'cluster.json': JSON.stringify({ nodes: ['host-a'] }),
        'workflow.json': JSON.stringify({ nodes: [{ parameters: {}, name: 'Start', type: 'n8n-nodes-base.start', typeVersion: 1, position: [0, 0] }], connections: {} }),
        'flow.json': JSON.stringify({ nodes: [{ id: 'one', data: {}, position: { x: 0, y: 0 } }], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }),
        'bad-shape.json': JSON.stringify({ version: 1, nodes: [{ id: 'a' }], edges: [] }),
        'changed.json': diagram('Orders API'),
      })
      write(dir, 'cluster.json', JSON.stringify({ nodes: ['host-a', 'host-b'] }))
      write(dir, 'workflow.json', JSON.stringify({ nodes: [{ parameters: {}, name: 'Start', type: 'n8n-nodes-base.start', typeVersion: 1, position: [0, 0] }, { parameters: {}, name: 'End', type: 'n8n-nodes-base.end', typeVersion: 1, position: [180, 0] }], connections: {} }))
      write(dir, 'flow.json', JSON.stringify({ nodes: [{ id: 'one', data: { label: 'One' }, position: { x: 10, y: 0 } }], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }))
      write(dir, 'bad-shape.json', diagram('Repaired API'))
      write(dir, 'changed.json', diagram('Orders API v2'))
      commitAll(dir)
      const result = run(dir)
      assert.equal(result.status, 0, result.log)
      assert.ok(!result.summary.includes('Error:'), 'files from other tools and a repaired bad shape do not fail the check')
      assert.match(result.summary, /- `cluster\.json` holds no diagram; skipped\./)
      assert.match(result.summary, /- `workflow\.json` holds no diagram; skipped\./)
      assert.match(result.summary, /- `flow\.json` holds no diagram; skipped\./)
      assert.match(result.summary, /- `bad-shape\.json` is new as a diagram on this branch; nothing to compare it against yet\./)
      assert.match(result.summary, /  Orders API → Orders API v2/)
    }
    // A Sruja file holding several diagrams is listed as not compared, not as an error.
    {
      const dir = newRepo({
        'bundle.json': bundle('Orders API'),
        'one-to-many.json': diagram('One API'),
        'many-to-one.json': bundle('Many API'),
        'removed-bundle.json': bundle('Removed API'),
      })
      write(dir, 'bundle.json', bundle('Orders API v2'))
      write(dir, 'one-to-many.json', bundle('One API'))
      write(dir, 'many-to-one.json', diagram('Many API'))
      rmSync(join(dir, 'removed-bundle.json'))
      write(dir, 'added-bundle.json', bundle('Added API'))
      commitAll(dir)
      const result = run(dir)
      assert.equal(result.status, 0, result.log)
      assert.ok(!result.summary.includes('Error:'), 'files holding several diagrams do not fail the check')
      assert.match(result.summary, /- `bundle\.json` holds several diagrams and was not compared\./)
      assert.match(result.summary, /- `one-to-many\.json` holds several diagrams and was not compared\./)
      assert.match(result.summary, /- `many-to-one\.json` held several diagrams on the base branch and was not compared\./)
      assert.match(result.summary, /- `removed-bundle\.json` held several diagrams on the base branch and was not compared\./)
      assert.match(result.summary, /- `added-bundle\.json` holds several diagrams and was not compared\./)
      assert.ok(!result.summary.includes('No diagram files changed'), 'several-diagram files are still changed diagrams')
    }
    // A file that held diagrams on the base and can no longer be read is an error, not "not compared".
    {
      const dir = newRepo({
        'conflict.json': bundle('Conflict API'),
        'plain.json': bundle('Plain API'),
        'empty-bundle.json': bundle('Empty API'),
        'bytes.json': bundle('Bytes API'),
        'one-to-list.json': diagram('List API'),
        'other-list.json': JSON.stringify({ diagrams: ['a', 'b'] }),
        'changed.json': diagram('Orders API'),
      })
      write(dir, 'conflict.json', `<<<<<<< HEAD\n${bundle('Conflict API v2')}`)
      write(dir, 'plain.json', '{"name":"x"}\n')
      write(dir, 'empty-bundle.json', '{"diagrams":[]}\n')
      write(dir, 'bytes.json', Buffer.concat([Buffer.from('{"nodes":[],"note":"'), Buffer.from([0xff]), Buffer.from('"}')]))
      write(dir, 'one-to-list.json', '{"diagrams":[1,2]}\n')
      write(dir, 'other-list.json', JSON.stringify({ diagrams: ['a', 'c'] }))
      write(dir, 'changed.json', diagram('Orders API v2'))
      commitAll(dir)
      const result = run(dir)
      assert.equal(result.status, 1, result.log)
      assert.match(result.summary, /Error: `conflict\.json` held a diagram on the base branch but is not valid JSON; it could not be compared\./)
      assert.match(result.summary, /Error: `plain\.json` held a diagram on the base branch but no longer reads as one; it could not be compared\./)
      assert.match(result.summary, /Error: `empty-bundle\.json` held a diagram on the base branch but no longer reads as one; it could not be compared\./)
      assert.match(result.summary, /Error: `bytes\.json` held a diagram on the base branch but could not be read; it could not be compared\./)
      assert.match(result.summary, /Error: `one-to-list\.json` held a diagram on the base branch but no longer reads as one; it could not be compared\./)
      assert.match(result.summary, /- `other-list\.json` holds no diagram; skipped\./)
      assert.match(result.summary, /## `changed\.json`/)
      assert.match(result.summary, /  Orders API → Orders API v2/)
      assert.ok(!result.summary.includes('not compared'), 'a broken file is not listed as several diagrams')
      assert.ok(!result.summary.includes('No diagram files changed'))
      assert.match(result.log, /5 changed file\(s\) could not be compared\./)
    }
    // A failed install fails the step with a clear message, not "nothing to compare".
    {
      const dir = newRepo({ 'diagram.json': diagram('Orders API') })
      write(dir, 'diagram.json', diagram('Orders API v2'))
      commitAll(dir)
      const result = run(dir, fakeTool('npm', '#!/bin/sh\necho "simulated npm failure" >&2\nexit 1\n'))
      assert.equal(result.status, 1, result.log)
      assert.match(result.summary, /Error: the comparison tool could not be installed; no diagram was compared\./)
      assert.match(result.log, /simulated npm failure/)
      assert.ok(!result.summary.includes('No diagram files changed'))
    }
    // An install that reports success but leaves the tool unable to run fails the step, not skipped.
    {
      const dir = newRepo({ 'diagram.json': diagram('Orders API') })
      write(dir, 'diagram.json', diagram('Orders API v2'))
      commitAll(dir)
      const result = run(dir, fakeTool('npm', '#!/bin/sh\nexit 0\n'))
      assert.equal(result.status, 1, result.log)
      assert.match(result.summary, /Error: the comparison tool could not run after it was installed; no diagram was compared\./)
      assert.ok(!result.summary.includes('skipped'), 'a tool that cannot run is not a skipped diagram')
      assert.ok(!result.summary.includes('## `diagram.json`'))
      assert.ok(!result.summary.includes('No diagram files changed'))
    }
    // A failed fetch fails the step with a clear message, without a real network outage.
    {
      const dir = newRepo({ 'diagram.json': diagram('Orders API') })
      write(dir, 'diagram.json', diagram('Orders API v2'))
      commitAll(dir)
      const fakeGit = `#!/bin/sh\nfor arg in "$@"; do\n  if [ "$arg" = "fetch" ]; then echo "simulated fetch failure" >&2; exit 1; fi\ndone\nexec ${quote(realGit)} "$@"\n`
      const result = run(dir, fakeTool('git', fakeGit))
      assert.equal(result.status, 1, result.log)
      assert.ok(result.summary.includes(`Error: the comparison tool could not be fetched at commit ${commit}; no diagram was compared.`))
      assert.match(result.log, /simulated fetch failure/)
      assert.ok(!result.summary.includes('No diagram files changed'))
    }
    // A classifier crash fails the check instead of passing as skipped.
    {
      const dir = newRepo({ 'diagram.json': diagram('Orders API') })
      write(dir, 'diagram.json', diagram('Orders API v2'))
      commitAll(dir)
      const fakeNode = `#!/bin/sh\ncase "$*" in\n  *"main.ts questions"*diagram.json*) printf 'simulated classifier crash\\n' >&2; exit 134 ;;\nesac\nexec ${quote(realNode)} "$@"\n`
      const result = run(dir, fakeTool('node', fakeNode))
      assert.equal(result.status, 1, result.log)
      assert.match(result.summary, /Error: `diagram\.json` could not be classified; the comparison tool could not be run\./)
      assert.ok(!result.summary.includes('skipped'), 'a classifier crash is not skipped')
    }
    // A failure while comparing cannot put a workflow command from the tool's message into the log.
    {
      const dir = newRepo({ 'diagram.json': diagram('Orders API') })
      write(dir, 'diagram.json', diagram('Orders API v2'))
      commitAll(dir)
      const fakeNode = `#!/bin/sh\ncase "$*" in\n  *"main.ts diff"*) printf 'first line\\n::error::fake command\\nsecond line\\n' >&2; exit 7 ;;\nesac\nexec ${quote(realNode)} "$@"\n`
      const result = run(dir, fakeTool('node', fakeNode))
      assert.equal(result.status, 1, result.log)
      assert.match(result.summary, /Error: `diagram\.json` could not be compared; the comparison tool message is in the job log\./)
      assert.ok(!result.log.includes('::error::'), 'the tool message is escaped before it reaches the log')
      assert.match(result.log, /first line/)
      assert.ok(!result.summary.includes('No diagram files changed'))
    }
    // The fence length is computed in linear time, so a long run of backticks stays fast.
    {
      const fence = compare.match(/^backticks_in\(\) \{\n[\s\S]*?^\}/m)
      assert.ok(fence, 'the compare step defines backticks_in')
      const started = Date.now()
      const done = spawnSync('bash', ['-c', `${fence[0]}\nbackticks_in "$1"; printf ' '; backticks_in "$2"; printf ' '; backticks_in "$3"`, '_', '`'.repeat(90000), '``a```b', 'plain'], { encoding: 'utf8' })
      const elapsed = Date.now() - started
      assert.equal(done.status, 0, done.stderr)
      assert.equal(done.stdout, '90000 3 0')
      assert.ok(elapsed < 1000, `a 90,000-character run took ${elapsed} ms`)
    }
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
})
