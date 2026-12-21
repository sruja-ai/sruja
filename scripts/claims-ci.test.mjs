import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')

const workflow = readFileSync(new URL('../.github/workflows/claims.yml', import.meta.url), 'utf8')
const triggers = workflow.split(/^on:\n/m)[1].split(/^permissions:/m)[0]
const job = workflow.split('\n  audit:\n')[1].split(/\n  [\w-]+:\n/)[0]

// The audit must keep hearing about every event class that can move a claim:
// all issue events (status and scope changes), all comment events (claims are
// created, corrected by edits and removed by deletes), manual dispatches and
// the periodic sweep. Dropping a trigger type or filtering paths would skip
// whole claim lives instead of only redundant runs.
test('triggers stay complete for issues, comments, dispatches and the periodic sweep', () => {
  assert.match(triggers, /^  issues:\n    types: \[opened, edited, labeled, unlabeled, reopened, closed, typed, untyped\]\n/m)
  assert.match(triggers, /^  issue_comment:\n    types: \[created, edited, deleted\]\n/m)
  assert.match(triggers, /^  workflow_dispatch:\n/m)
  assert.match(triggers, /^  schedule:\n    - cron: '17 \*\/6 \* \* \*'\n/m)
  assert.doesNotMatch(triggers, /^ *(paths|branches(-ignore)?):/m, 'no event filters on any trigger')
})

test('the audit job keeps its blocking steps, isolation and coalescing', () => {
  assert.match(workflow, /^permissions:\n  contents: read\n  issues: read\n/m)
  assert.match(job, /^    concurrency:\n      group: audit-claims\n      cancel-in-progress: true\n/m)
  assert.match(job, /^    timeout-minutes: 10\n/m)
  assert.match(job, /^        with:\n          persist-credentials: false\n/m)
  assert.match(job, /^      - run: node --test scripts\/claims-ci\.test\.mjs\n/m)
  assert.match(job, /^      - run: node --test scripts\/audit-claims\.test\.mjs\n/m)
  assert.match(job, /^      - run: node scripts\/audit-claims\.mjs\n        env:\n          GH_TOKEN: \$\{\{ github\.token \}\}\n/m)
  assert.doesNotMatch(job, /continue-on-error/, 'the audit job must stay blocking')
  // Step keys sit at six spaces or deeper; the one legitimate job-level `if`
  // sits at four and is pinned exactly below.
  assert.doesNotMatch(job, /^ {6,}if:/m, 'steps must not carry their own conditions')
})

// The skip condition must be structurally exactly this: one job-level `if:`
// line whose scalar, wrapped in `${{ }}`, is this expression. GitHub evaluates
// `contains` case-insensitively and compares with loose equality where null
// and the empty string both coerce to 0, so a missing body is `!= ''` false
// and stays audited. Substring pinning alone could let a reordered or negated
// condition through, hence exact equality.
const skipCondition = "github.event.issue.pull_request == null && !(github.event_name == 'issue_comment' && github.event.action == 'created' && github.event.comment.body != '' && !contains(github.event.comment.body, 'claimed') && !contains(github.event.comment.body, 'release'))"

function jobIfValue() {
  const lines = job.split('\n')
  const index = lines.findIndex(line => /^    if: /.test(line))
  assert.ok(index >= 0, 'the audit job must set an if condition')
  assert.equal(lines.filter(line => /^    if: /.test(line)).length, 1,
    'the audit job must have exactly one job-level if')
  // A plain scalar folds across lines, so a more-indented continuation after
  // the if line would silently extend the condition. Only a key at the same
  // job level or a dedent may follow.
  for (let i = index + 1; i < lines.length; i++) {
    if (lines[i].trim() === '') continue
    assert.ok(lines[i].length - lines[i].trimStart().length <= 4,
      `the job if must end on its line, not fold onto a continuation: ${lines[i]}`)
    break
  }
  const value = lines[index].replace(/^    if: */, '').trim()
  assert.ok(/^\$\{\{/.test(value) && /\}\}$/.test(value), `the job if must wrap one expression, saw: ${value}`)
  return value.replace(/^\$\{\{/, '').replace(/\}\}$/, '').replace(/\s+/g, ' ').trim()
}

test('the skip condition stays exactly the audited expression', () => {
  assert.equal(jobIfValue(), skipCondition)
})

// The skip is only sound while it covers every marker the audit itself acts on,
// so pin how activeClaims() reads a body: two release shapes and one claim shape.
const audit = readFileSync(new URL('./audit-claims.mjs', import.meta.url), 'utf8')
const recognition = audit.split('\nexport function activeClaims')[1].split(/\nexport function /)[0]

test('the skip covers every marker the audit acts on', () => {
  assert.equal([...recognition.matchAll(/body\.match\(|\.test\(body\)/g)].length, 3,
    'activeClaims() reads comment bodies differently: change the skip in claims.yml and auditShouldRun with it')
  for (const shape of ['/^Release: (\\S+)$/', '/^Release comment: (\\d+)$/', '/^Claimed by\\b/i.test(body)']) {
    assert.ok(recognition.includes(shape), `activeClaims() no longer recognises ${shape}: narrow the skip with it`)
  }
  for (const marker of ['claimed', 'release']) {
    assert.ok(skipCondition.includes(`'${marker}'`), `the skip must keep auditing comments with '${marker}'`)
  }
})

// Mirrors the pinned expression above for the runners GitHub actually uses:
// contains is case-insensitive and `!= ''` treats a missing body as present
// for the audit (null and '' both coerce to 0 under loose equality). Keep
// this in sync when the pinned scalar changes; the equality test above makes
// any such change a visible review diff.
function auditShouldRun(eventName, event) {
  if (event.issue?.pull_request != null) return false
  if (eventName !== 'issue_comment') return true
  if (event.action !== 'created') return true
  const body = event.comment?.body ?? ''
  if (body === '') return true
  const lower = body.toLowerCase()
  return lower.includes('claimed') || lower.includes('release')
}

test('claims, releases, edits, deletes and periodic sweeps still audit', () => {
  const claim = 'Claimed by @koladilip\nBranch: task/438-claim-events\nBase SHA: ' + 'a'.repeat(40) + '\nTouches: .github/workflows/claims.yml\nAcceptance: Run.'
  const run = (eventName, event) => assert.ok(auditShouldRun(eventName, event),
    `${eventName} ${event.action} should audit: ${event.comment?.body ?? ''}`)
  run('schedule', {})
  run('workflow_dispatch', {})
  for (const action of ['opened', 'edited', 'labeled', 'unlabeled', 'reopened', 'closed', 'typed', 'untyped']) {
    run('issues', { action, issue: {} })
  }
  for (const action of ['edited', 'deleted']) {
    run('issue_comment', { action, issue: {}, comment: { body: 'still unrelated' } })
  }
  run('issue_comment', { action: 'edited', issue: {}, comment: { body: claim } })
  run('issue_comment', { action: 'created', issue: {}, comment: { body: claim } })
  for (const body of ['Release: task/438-claim-events', 'Release comment: 7917927600', 'release: task/1-x', 'CLAIMED by @writer']) {
    run('issue_comment', { action: 'created', issue: {}, comment: { body } })
  }
  for (const comment of [{}, { body: '' }]) {
    run('issue_comment', { action: 'created', issue: {}, comment })
  }
  // 'released' contains 'release', so a plain unrelated remark with it still
  // audits: accepted false positive, never a false skip.
  run('issue_comment', { action: 'created', issue: {}, comment: { body: 'the released candidate looks right' } })
})

test('only unrelated unedited new comments skip the audit', () => {
  const skip = (eventName, event) => assert.ok(!auditShouldRun(eventName, event),
    `${eventName} ${event.action} should skip: ${event.comment?.body ?? ''}`)
  for (const body of ['Looks good, thanks!', 'Is the dark theme coming to the Library too?']) {
    skip('issue_comment', { action: 'created', issue: {}, comment: { body } })
  }
  // Comments on pull requests were never audited and stay excluded.
  skip('issue_comment', { action: 'created', issue: { pull_request: {} }, comment: { body: 'PR chatter' } })
})
