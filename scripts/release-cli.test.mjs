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
  assert.doesNotMatch(job, /actions\/checkout|npm ci|bun install/)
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

test('Release Please creates a dispatchable tag while the release is still editable', () => {
  const config = JSON.parse(readFileSync(new URL('../release-please-config.json', import.meta.url), 'utf8'))
  assert.equal(config.draft, true)
  assert.equal(config['force-tag-creation'], true)
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  assert.match(ci, /steps\.release\.outputs\.release_created == 'true'[\s\S]*steps\.release\.outputs\.tag_name[\s\S]*gh workflow run release-cli.yml --ref "\$TAG"/)
})

test('only publish a matching draft after both uploads succeed', () => {
  const publish = workflow.split('\n  publish:\n')[1].split('\n  npm:\n')[0]
  const verifyAsset = job.split('        run: |\n')[1].split('\n      - ')[0]
  const [, check, upload] = publish.split('        run: |\n').map(part => part.split('\n      - ')[0])
  const dir = mkdtempSync(join(tmpdir(), 'sruja-draft-'))
  const pkg = 'sruja-cli-1.2.3.tgz'
  const assets = [pkg, pkg + '.intoto.jsonl'].map(name => ({ name, state: 'uploaded' }))
  try {
    function trial(isDraft, files, fail = '', targetCommitish = 'abc', latest = 'sruja-v1.1.10') {
      const result = spawnSync('bash', ['-euo', 'pipefail', '-c', `
        rm -f release/*.intoto.jsonl
        mkdir -p release
        touch release/${pkg} bundle
        : > outputs
        gh() {
          case "$1 $2" in
            'api '*) echo abc ;;
            'release view')
              if [[ "$3" == --repo ]]; then
                test -n "$LATEST" || return 1
                echo "$LATEST"
              else
                echo "$RELEASE"
              fi ;;
            'release upload') echo "$4"; test "$4" != "$FAIL" ;;
            'release edit')
              test "$4" = --draft=false || exit 8
              case "$5" in
                --latest=true) LATEST=$GITHUB_REF_NAME ;;
                --latest=false) ;;
                *) exit 7 ;;
              esac
              echo "published $LATEST" ;;
            *) exit 9 ;;
          esac
        }
        ${check}
        test -s outputs || exit 0
        PACKAGE=$(cut -d= -f2 outputs)
        ${upload}
        if [[ "$LATEST" != "$GITHUB_REF_NAME" ]]; then
          ${verifyAsset}
        fi
      `], { cwd: dir, encoding: 'utf8', env: {
        PATH: process.env.PATH, GITHUB_OUTPUT: 'outputs', GITHUB_SHA: 'abc',
        GITHUB_REF_NAME: 'sruja-v1.2.3', GITHUB_REPOSITORY: 'test/repo',
        BUNDLE: 'bundle', FAIL: fail, LATEST: latest, RELEASE: JSON.stringify({ isDraft, assets: files, targetCommitish }),
      } })
      return result
    }
    for (const files of [[], assets.slice(1), assets]) {
      const run = trial(true, files)
      assert.equal(run.status, 0, run.stderr)
      assert.equal(run.stdout, `release/${pkg}.intoto.jsonl\nrelease/${pkg}\npublished sruja-v1.2.3\n`)
    }
    const older = trial(true, assets, '', 'abc', 'sruja-v1.2.10')
    assert.equal(older.status, 0, older.stderr)
    assert.match(older.stdout, /published sruja-v1\.2\.10\n::notice::Skipping registry publication/)
    for (const run of [trial(true, [], '', 'abc', ''), trial(true, [], '', 'abc', 'unexpected'),
      trial(true, [], 'release/' + pkg), trial(true, [], 'release/' + pkg + '.intoto.jsonl'),
      trial(true, [], '', 'wrong'), trial(false, assets.slice(1)), trial(false, [])]) {
      assert.notEqual(run.status, 0)
      assert.doesNotMatch(run.stdout, /published /)
    }
    const complete = trial(false, assets)
    assert.equal(complete.status, 0, complete.stderr)
    assert.doesNotMatch(complete.stdout, /release\/|published /)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
