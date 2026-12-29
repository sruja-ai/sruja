// Install exactly the archive produced by npm pack, outside the checkout. A fresh cache
// and offline mode make a new registry dependency fail even on a warm CI runner.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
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
  const probe = execFileSync(process.execPath, [
    join(skill, 'scripts/capabilities.mjs'), '--allow', 'examples', '--require', 'review_open', '--require', 'review_preview', '--bin', cli,
  ], { encoding: 'utf8' })
  assert.equal(JSON.parse(probe).ok, true)
} finally {
  rmSync(sandbox, { recursive: true, force: true })
}
