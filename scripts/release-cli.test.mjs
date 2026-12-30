import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'

const workflow = readFileSync(new URL('../.github/workflows/release-cli.yml', import.meta.url), 'utf8')
const job = workflow.split('\n  npm:\n')[1]

test('npm publishing requires a signed release, explicit opt-in and OIDC', () => {
  assert.match(workflow, /on:\n  workflow_dispatch:\n\npermissions:/)
  assert.doesNotMatch(job, /NODE_AUTH_TOKEN|NPM_TOKEN|packages: write/)
  assert.match(job, /needs: publish\n    if: github.repository == 'sruja-ai\/sruja' && vars.NPM_PUBLISH_ENABLED == 'true' && startsWith/)
  assert.match(job, /id-token: write/)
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
    function trial(status, bytes = 'signed', delay = 0) {
      rmSync(join(dir, 'fetched'), { recursive: true, force: true })
      return spawnSync('bash', ['-euo', 'pipefail', '-c', `
        curl() { echo "$STATUS"; }
        sleep() { echo "$1" >> fetched/waits; }
        npm() {
          case "$1" in
            publish) echo published ;;
            pack)
              echo attempt >> fetched/attempts
              if (( $(wc -l < fetched/attempts) <= DELAY )); then return 1; fi
              printf %s "$BYTES" > fetched/fetched.tgz
              echo fetched.tgz ;;
            *) exit 9 ;;
          esac
        }
        ${script}
      `], { cwd: dir, encoding: 'utf8', env: {
        PATH: process.env.PATH, VERSION: '1.2.3',
        STATUS: String(status), BYTES: bytes, DELAY: String(delay),
      } })
    }
    const first = trial(404)
    assert.equal(first.status, 0, first.stderr)
    assert.equal(first.stdout, 'published\n')
    const delayed = trial(404, 'signed', 30)
    assert.equal(delayed.status, 0, delayed.stderr)
    assert.equal(delayed.stdout, 'published\n')
    const timeout = trial(404, 'signed', 100)
    assert.notEqual(timeout.status, 0)
    assert.equal(timeout.stdout, 'published\n')
    assert.match(timeout.stderr, /Could not download @sruja\/cli@1\.2\.3 after 31 attempts/)
    assert.equal(readFileSync(join(dir, 'fetched', 'attempts'), 'utf8'), 'attempt\n'.repeat(31))
    assert.equal(readFileSync(join(dir, 'fetched', 'waits'), 'utf8'), '20\n'.repeat(30))
    const retry = trial(200)
    assert.equal(retry.status, 0, retry.stderr)
    assert.doesNotMatch(retry.stdout, /published/)
    for (const failure of [trial(200, 'changed'), trial(403), trial(500)]) {
      assert.notEqual(failure.status, 0)
      assert.doesNotMatch(failure.stdout, /published/)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
