import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SMOKE_GROUPS, checksFor } from './smoke-groups.mjs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')

// Both jobs cache the Playwright browser binaries, so their install step only runs apt-get for the
// system packages, and nothing caches that. The step took 8s to over 9m58s on identical runs
// (#565) and 11m34s on a slow mirror (run 52741290864), while smoke:webkit itself runs about
// 11.5 to 15 minutes, so every job here keeps at least a 20-minute budget. The webkit smoke job
// budgets 30: a slow install and the long suite can land in the same run (#1313). A mirror that
// stalls longer still times out.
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

test('jobs that apt-install Playwright system packages keep at least the 20-minute slow-mirror budget', () => {
  for (const [workflow, name] of [['smoke-browsers', 'smoke'], ['ci', 'browser-walks']]) {
    const text = job(workflow, name)
    // The reason for the budget: revisit it if the apt install ever goes.
    assert.match(text, /bun run playwright install-deps /, `${workflow}.yml ${name} no longer installs system packages`)
  }
  // browser-walks sets one job-wide budget; smoke binds timeout-minutes to a per-browser matrix
  // budget, so every listed browser needs its own numeric entry, and webkit's measured slow
  // install plus the long suite pins 30 (#1313).
  assert.ok(timeoutMinutes(job('ci', 'browser-walks')) >= APT_INSTALL_JOB_MINUTES,
    `ci.yml browser-walks: timeout-minutes is below ${APT_INSTALL_JOB_MINUTES}; a job that apt-installs Playwright's system packages needs at least that (#565)`)
  const smoke = job('smoke-browsers', 'smoke')
  assert.match(smoke, /^    timeout-minutes: \$\{\{ matrix\.job-timeout-minutes \}\}\n/m,
    'smoke-browsers.yml smoke must bind timeout-minutes to the per-browser matrix budget')
  const browsers = smoke.match(/^        browser: \[(.+)\]\n/m)[1].split(', ')
  const budgets = {}
  for (const browser of browsers) {
    const match = smoke.match(
      new RegExp(`^          - browser: ${browser}\\n            job-timeout-minutes: (\\d+)\\n`, 'm'))
    assert.ok(match, `smoke-browsers.yml smoke matrix include has no job-timeout-minutes for ${browser}`)
    budgets[browser] = Number(match[1])
    assert.ok(budgets[browser] >= APT_INSTALL_JOB_MINUTES,
      `smoke-browsers.yml smoke ${browser}: job-timeout-minutes is ${budgets[browser]}; a job that apt-installs Playwright's system packages needs at least ${APT_INSTALL_JOB_MINUTES} (#565)`)
  }
  assert.deepEqual(budgets, { webkit: 30, firefox: 20 })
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
  const steps = job('ci', 'browser-walks').split('      - run: bun --bun run vite build\n')[1].split(/^      - /m).slice(1)
  assert.ok(steps.length > 10)
  for (const step of steps) assert.match(step, /^if: matrix\.group [!=]= 'separate'\n/)
})
