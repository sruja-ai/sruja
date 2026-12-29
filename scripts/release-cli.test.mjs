import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'

const workflow = readFileSync(new URL('../.github/workflows/release-cli.yml', import.meta.url), 'utf8')
const job = workflow.split('\n  github-packages:\n')[1]

test('only the release job following signing can write GitHub Packages', () => {
  assert.match(workflow, /on:\n  workflow_dispatch:\n\npermissions:/)
  assert.equal(workflow.match(/packages: write/g)?.length, 1)
  assert.match(job, /needs: publish\n    if: github.repository == 'sruja-ai\/sruja' && startsWith/)
  assert.match(job, /packages: write/)
  assert.doesNotMatch(job, /actions\/checkout|npm ci/)
  assert.match(job, /gh attestation verify .*--repo/)
  assert.match(job, /--source-ref "\$GITHUB_REF" --source-digest "\$GITHUB_SHA"/)
})

test('registry retries compare bytes, never overwrite and fail closed on lookup errors', () => {
  const script = job.split('        run: |\n').at(-1)
  assert.match(script, /npm publish/)
  const dir = mkdtempSync(join(tmpdir(), 'sruja-publish-'))
  try {
    writeFileSync(join(dir, 'sruja-cli-1.2.3.tgz'), 'signed')
    // Exercise the actual shell with local stand-ins for every network command.
    function trial(status, versions, bytes = 'signed') {
      return spawnSync('bash', ['-euo', 'pipefail', '-c', `
        curl() { echo "$METADATA" > metadata.json; echo "$STATUS"; }
        npm() {
          case "$1" in
            publish) echo published ;;
            pack) printf %s "$BYTES" > fetched.tgz; echo fetched.tgz ;;
            *) exit 9 ;;
          esac
        }
        ${script}
      `], { cwd: dir, encoding: 'utf8', env: {
        PATH: process.env.PATH, VERSION: '1.2.3', NODE_AUTH_TOKEN: 'fixture',
        STATUS: String(status), METADATA: JSON.stringify({ versions }), BYTES: bytes,
      } })
    }
    for (const status of [404, 200]) {
      const first = trial(status, {})
      assert.equal(first.status, 0, first.stderr)
      assert.equal(first.stdout, 'published\n')
    }
    const existing = { '1.2.3': {} }
    const retry = trial(200, existing)
    assert.equal(retry.status, 0, retry.stderr)
    assert.equal(retry.stdout, '')
    for (const failure of [trial(200, existing, 'changed'), trial(403, {}), trial(500, {})]) {
      assert.notEqual(failure.status, 0)
      assert.doesNotMatch(failure.stdout, /published/)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
