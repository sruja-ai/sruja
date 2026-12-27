import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SMOKE_GROUPS, checksFor } from './smoke-groups.mjs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')

// Both jobs cache the Playwright browser binaries, so their install step only runs apt-get for the
// system packages, and nothing caches that. On 23 Dec 2026 the step took 8s to over 9m58s on
// identical runs (#565), and the 10-minute job clock cancelled four of them before any smoke ran.
// Every other step in these jobs stays under about 3.5 minutes, so 20 minutes holds the slowest
// install seen plus the workload with margin. A mirror that stalls longer still times out.
const APT_INSTALL_JOB_MINUTES = 20

function job(workflow, name) {
  const text = readFileSync(new URL(`../.github/workflows/${workflow}.yml`, import.meta.url), 'utf8')
  const section = text.split(`\n  ${name}:\n`)[1]
  assert.ok(section, `${workflow}.yml has no job ${name}`)
  return section.split(/\n  [\w-]+:\n/)[0]
}

function timeoutMinutes(jobText) {
  const match = jobText.match(/^    timeout-minutes: (\d+)\n/m)
  assert.ok(match, 'the job must set timeout-minutes as a whole number of minutes')
  return Number(match[1])
}

test('jobs that apt-install Playwright system packages budget 20 minutes for a slow mirror', () => {
  for (const [workflow, name] of [['smoke-browsers', 'smoke'], ['ci', 'browser-walks']]) {
    const text = job(workflow, name)
    // The reason for the budget: revisit it if the apt install ever goes.
    assert.match(text, /npx playwright install-deps /, `${workflow}.yml ${name} no longer installs system packages`)
    const minutes = timeoutMinutes(text)
    assert.ok(minutes >= APT_INSTALL_JOB_MINUTES,
      `${workflow}.yml ${name}: timeout-minutes is ${minutes}; a job that apt-installs Playwright's system packages needs at least ${APT_INSTALL_JOB_MINUTES} (#565)`)
  }
})

test('CI runs every group of browser checks, and each check is in one group', () => {
  const groups = job('ci', 'browser-walks').match(/^        group: \[(.+)\]$/m)?.[1].split(', ')
  assert.deepEqual(groups, [...Object.keys(SMOKE_GROUPS), 'separate'])
  const checks = checksFor('chromium')
  assert.ok(checks.length > 50)
  assert.equal(new Set(checks).size, checks.length)
  assert.deepEqual(Object.keys(SMOKE_GROUPS).flatMap((group) => checksFor('chromium', group)), checks)
  assert.throws(() => checksFor('chromium', 'not-a-group'), /There is no smoke group/)
})

test('each step of the walks runs in the groups or in the separate one', () => {
  const steps = job('ci', 'browser-walks').split('      - run: npx vite build\n')[1].split(/^      - /m).slice(1)
  assert.ok(steps.length > 10)
  for (const step of steps) assert.match(step, /^if: matrix\.group [!=]= 'separate'\n/)
})
