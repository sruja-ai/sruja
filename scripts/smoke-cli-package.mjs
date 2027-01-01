// Install exactly the archive produced by npm pack, outside the checkout. A fresh cache
// and offline mode make a new registry dependency fail even on a warm CI runner.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

assert.equal(process.argv.length, 3, 'Expected one CLI archive')
const archive = resolve(process.argv[2])
const integrity = 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64')
const sandbox = mkdtempSync(join(tmpdir(), 'sruja-cli-'))
try {
  execFileSync('npm', [
    'install', '--engine-strict', '--offline', '--cache', join(sandbox, 'cache'), '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', archive,
  ], { cwd: sandbox, stdio: 'inherit' })
  const { packages } = JSON.parse(readFileSync(join(sandbox, 'package-lock.json'), 'utf8'))
  assert.deepEqual(Object.keys(packages).sort(), ['', 'node_modules/@sruja/cli'])
  assert.equal(packages['node_modules/@sruja/cli'].integrity, integrity)

  const installed = join(sandbox, 'node_modules/@sruja/cli')
  const readme = readFileSync(join(installed, 'README.md'), 'utf8')
  assert.equal(readme, readFileSync('cli/README.md', 'utf8'))
  assert.match(readme, /npx @sruja\/cli --help/)
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@sruja/cli')
  assert.equal(manifest.publishConfig.registry, 'https://registry.npmjs.org')
  assert.equal(manifest.private, undefined)
  assert.equal(manifest.scripts, undefined)
  for (const file of ['LICENSE-MIT', 'LICENSE-APACHE']) {
    assert.deepEqual(readFileSync(join(installed, file)), readFileSync(file))
  }
  for (const notice of ['ajv-MIT.txt', 'fast-uri-BSD-3-Clause.txt']) {
    assert.ok(readFileSync(join(installed, 'licences', notice)).length > 0)
  }
  const cli = join(sandbox, 'node_modules/.bin/sruja')
  function run(command, args, status = 0) {
    const result = spawnSync(command, args, { cwd: sandbox, encoding: 'utf8', timeout: 30000 })
    if (result.error) throw result.error
    assert.equal(result.status, status, result.stderr || result.stdout)
    return result
  }
  assert.match(run(cli, ['--help']).stdout, /Usage:/)
  assert.match(run(cli, ['check', resolve('examples/code-hosting-ci.json')]).stdout, /core-no-timeout/)
  const fixed = join(installed, 'examples/checkout-fixed.json')
  const incident = join(installed, 'examples/checkout-incident.json')
  assert.match(run(cli, ['diff', '--gate', fixed, incident], 1).stdout, /new invariant: core-retry-amplification/)
  assert.match(run(cli, ['diff', '--gate', incident, fixed]).stdout, /no invariant was added/)
  await checkEditor(cli, sandbox, fixed)
  execFileSync('python3', ['scripts/mcp-example.py', cli], { stdio: 'inherit' })
  const skill = join(installed, 'skills/sruja')
  assert.deepEqual(readFileSync(join(skill, 'SKILL.md')), readFileSync('skills/sruja/SKILL.md'))
  const capabilities = join(skill, 'scripts/capabilities.mjs')
  const missing = run(process.execPath, [capabilities, '--allow', '.', '--bin', join(sandbox, 'missing')], 1)
  assert.match(JSON.parse(missing.stdout).error, /not found/)
  const invalid = run(process.execPath, [capabilities, '--invalid'], 2)
  assert.match(invalid.stderr, /Unknown option/)
  const unavailable = run(process.execPath, [capabilities, '--allow', '.', '--bin', cli, '--require', 'absent_tool'], 1)
  assert.deepEqual(JSON.parse(unavailable.stdout).missingTools, ['absent_tool'])
  const probe = execFileSync(process.execPath, [
    capabilities, '--allow', 'examples', '--require', 'review_open', '--require', 'review_preview', '--bin', cli,
  ], { encoding: 'utf8' })
  assert.equal(JSON.parse(probe).ok, true)
  const help = execFileSync(process.execPath, [capabilities, '--help'], { encoding: 'utf8' })
  assert.match(help, /^Usage:/)
  // Simulate a runtime without the entry-point flag (older Node versions lack it): the installed copy must
  // refuse with a clear diagnostic rather than exit 0 with no output.
  const loader = join(sandbox, 'remove-import-meta-main.mjs')
  writeFileSync(loader, `import { registerHooks } from 'node:module'
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context)
    if (!url.endsWith('/capabilities.mjs')) return result
    const text = typeof result.source === 'string' ? result.source : Buffer.from(result.source).toString('utf8')
    const at = text.startsWith('#!') ? text.indexOf('\\n') + 1 : 0
    return { ...result, source: text.slice(0, at) + 'delete import.meta.main\\n' + text.slice(at) }
  },
})
`, 'utf8')
  const absent = spawnSync(process.execPath, ['--import', loader, capabilities, '--allow', 'examples'], { encoding: 'utf8' })
  assert.equal(absent.status, 2)
  assert.equal(absent.stdout, '')
  assert.match(absent.stderr, /import\.meta\.main/)
} finally {
  rmSync(sandbox, { recursive: true, force: true })
}

// Exercise the bundled editor without opening a browser or logging the one-time code.
async function checkEditor(cli, cwd, file) {
  const server = spawn(cli, ['mcp', '--allow', dirname(file), '--link', file, '--no-open'], {
    cwd, timeout: 15000,
  })
  const closed = once(server, 'close')
  try {
    for await (const line of createInterface({ input: server.stderr })) {
      const address = line.match(/http:\/\/127\.0\.0\.1:\d+\/#link=\S+/)
      if (!address) continue
      const response = await fetch(new URL(address[0]).origin, { signal: AbortSignal.timeout(5000) })
      assert.equal(response.status, 200)
      assert.match(await response.text(), /<div id="root">/)
      server.stdin.end()
      const [status] = await closed
      assert.equal(status, 0)
      return
    }
    assert.fail('No editor link received')
  } finally {
    server.kill()
  }
}
