// Install exactly the archive produced by npm pack, outside the checkout. A fresh cache
// and offline mode make a new registry dependency fail even on a warm CI runner.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

assert.equal(process.argv.length, 3, 'Expected one CLI archive')
const archive = resolve(process.argv[2])
const integrity = 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64')
const sandbox = mkdtempSync(join(tmpdir(), 'sruja-cli-'))
try {
  execFileSync('npm', [
    'install', '--offline', '--cache', join(sandbox, 'cache'), '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', archive,
  ], { cwd: sandbox, stdio: 'inherit' })
  const { packages } = JSON.parse(readFileSync(join(sandbox, 'package-lock.json'), 'utf8'))
  assert.deepEqual(Object.keys(packages).sort(), ['', 'node_modules/@sruja/cli'])
  assert.equal(packages['node_modules/@sruja/cli'].integrity, integrity)

  const installed = join(sandbox, 'node_modules/@sruja/cli')
  for (const notice of ['ajv-MIT.txt', 'fast-uri-BSD-3-Clause.txt']) {
    assert.ok(readFileSync(join(installed, 'licences', notice)).length > 0)
  }
  const cli = join(sandbox, 'node_modules/.bin/sruja')
  execFileSync(cli, ['check', 'examples/code-hosting-ci.json'], { stdio: 'inherit' })
  execFileSync('python3', ['scripts/mcp-example.py', cli], { stdio: 'inherit' })
  const skill = join(installed, 'skills/sruja')
  assert.deepEqual(readFileSync(join(skill, 'SKILL.md')), readFileSync('skills/sruja/SKILL.md'))
  const capabilities = join(skill, 'scripts/capabilities.mjs')
  const probe = execFileSync(process.execPath, [
    capabilities, '--allow', 'examples', '--require', 'review_open', '--require', 'review_preview', '--bin', cli,
  ], { encoding: 'utf8' })
  assert.equal(JSON.parse(probe).ok, true)
  const help = execFileSync(process.execPath, [capabilities, '--help'], { encoding: 'utf8' })
  assert.match(help, /^Usage:/)
  // Simulate a runtime without the entry-point flag, as Node versions before 22.18 have: the installed copy must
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
