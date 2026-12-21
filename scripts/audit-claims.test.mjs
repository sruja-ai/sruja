import assert from 'node:assert/strict'
import { auditIssues, readIssues, readyIssues, runAudit } from './audit-claims.mjs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')

function issue(number = 1, path = 'src/editor', surface = 'canvas') {
  return {
    number,
    type: { name: 'Task' },
    parent_issue_url: 'parent',
    sub_issues_summary: { total: 0 },
    issue_dependencies_summary: { blocked_by: 0 },
    labels: ['status: in progress', 'surface: ' + surface].map(name => ({ name })),
    body: `Touches: ${path}\nAcceptance: Verify behavior`,
    history: [{ user: { login: 'koladilip' }, body: `Claimed by @koladilip
Branch: task/${number}-change
Base SHA: 2582d3a186e37d31475b4451f48d6dd6cbcd239c
Touches: ${path}
Acceptance: Run tests.` }],
  }
}

test('accepts form headings and ignores unclaimed ready scope and queued legacy work', () => {
  const ready = issue(2)
  ready.type.name = 'Bug'
  ready.labels[0].name = 'status: ready'
  ready.history = []
  ready.body = '### Touches\r\n\r\nsrc/editor/\r\n\r\n### Acceptance\r\n\r\nVerify behavior'
  assert.deepEqual(auditIssues([issue(), ready, { ...issue(3), labels: [], body: null }]), [])
  ready.body = ready.body.replace('Verify behavior', '_No response_')
  assert.match(auditIssues([ready]).join(), /Acceptance/)
})

test('reports files, directories and trailing wildcards across claims at path boundaries', () => {
  for (const path of ['src/editor/', 'src/editor/map.ts', 'src/edit*']) {
    const second = issue(2, path, 'map')
    assert.match(auditIssues([issue(), second]).join(), /overlaps #1/)
  }
  assert.deepEqual(auditIssues([issue(), issue(2, 'src/editorial', 'map')]), [])
})

test('detects shared surfaces, duplicate branches and simultaneous claims', () => {
  const second = issue(2, 'docs/')
  second.history[0].body = second.history[0].body.replace('2-change', '1-change')
  assert.match(auditIssues([issue(), second]).join(), /duplicate branch.*shares surface/)
  second.history.push(issue().history[0])
  assert.match(auditIssues([second]).join(), /duplicate active claims/)
})

test('rejects non-leaves, blocked work and incomplete metadata', () => {
  for (const [patch, reason] of [
    [{ parent_issue_url: null }, /leaf/],
    [{ type: { name: 'Feature' } }, /leaf/],
    [{ sub_issues_summary: { total: 1 } }, /leaf/],
    [{ issue_dependencies_summary: { blocked_by: 1 } }, /blocked/],
    [{ body: '' }, /Touches.*Acceptance/],
    [{ labels: [{ name: 'status: blocked' }] }, /blocked.*surface/],
    [{ history: [] }, /missing active/],
    [{ history: [{ user: { login: 'koladilip' }, body: 'Claimed by @writer' }] }, /Branch.*Base SHA.*Acceptance.*Touches/],
  ]) assert.match(auditIssues([{ ...issue(), ...patch }]).join(), reason)
})

test('only a standalone release clears an earlier matching branch', () => {
  const first = issue()
  first.labels[0].name = 'status: in review'
  const release = { user: { login: 'koladilip' }, body: 'Release: task/1-change' }
  first.history.push({ user: { login: 'koladilip' }, body: release.body + '\nnotes' }, { user: { login: 'koladilip' }, body: 'Release: task/2-change' })
  assert.ok(auditIssues([first, issue(2)]).length)
  first.history.push(release)
  assert.deepEqual(auditIssues([first, issue(2)]), [])
  first.history.push(issue().history[0])
  assert.ok(auditIssues([first, issue(2)]).length)
})

test('releases a branchless claim before correction without retaining its old paths', () => {
  const first = issue()
  const corrected = first.history[0]
  const broken = { ...corrected, id: 1234567890,
    body: corrected.body.replace(/^Branch: .*\n/m, '').replace('src/editor', 'docs/') }
  const release = { user: corrected.user, body: 'Release comment: 1234567890' }
  const second = issue(2, 'docs/index.md', 'guide')
  first.history = [release, broken, { ...release, user: { login: 'other' } },
    { ...release, body: release.body + '\nnotes' }, { ...release, body: 'Release comment: 123456789' }]
  assert.match(auditIssues([first, second]).join(), /invalid Branch.*overlaps #1/)
  first.history.push(release, { ...corrected, id: 1234567891 })
  assert.deepEqual(auditIssues([first, second]), [])
})

test('releasing one comment preserves an earlier claim by the same account on the same branch', () => {
  const first = issue()
  const claim = first.history[0]
  claim.id = 1234567891
  first.history.push({ ...claim, id: 1234567890, body: claim.body.replace('src/editor', 'other/') },
    { user: claim.user, body: 'Release comment: 1234567890' })
  assert.deepEqual(auditIssues([first]), [])
})

test('paginates GET requests for issues and comments, skipping PRs and queued work', () => {
  const endpoints = []
  const { history, ...record } = issue()
  const issues = readIssues((command, args) => {
    assert.equal(command, 'gh')
    assert.deepEqual(args.slice(0, -1), ['api', '--method', 'GET', '--paginate', '--slurp'])
    const endpoint = args.at(-1)
    endpoints.push(endpoint)
    return JSON.stringify(endpoint.includes('/comments?')
      ? [[{ user: { login: 'koladilip' }, body: 'earlier discussion' }], history]
      : [[{ pull_request: {}, comments: 1 }, { labels: [], comments: 1 }], [{ ...record, comments: 2 }]])
  })
  assert.equal(endpoints.length, 2)
  assert.match(endpoints[1], /issues\/1\/comments/)
  assert.equal(issues.length, 1)
  assert.deepEqual(auditIssues(issues), [])
})

test('accepts existing space-delimited claims and rejects impersonation or unrelated releases', () => {
  const first = issue()
  first.history[0].body = first.history[0].body.replaceAll(': ', ' ')
  first.history.push({ user: { login: 'other' }, body: 'Release: task/1-change' })
  assert.deepEqual(auditIssues([first]), [])
  first.history[0].user.login = 'other'
  assert.match(auditIssues([first]).join(), /missing active/)
  first.history.pop()
  assert.match(auditIssues([first]).join(), /mismatched claimant/)
})

test('reserves and releases legacy Unique branch and Files claims', () => {
  const first = issue(1, 'docs/, src/editor')
  const comment = first.history[0]
  comment.body = comment.body.replaceAll(': ', ' ').replace('Branch ', 'Unique branch ')
    .replace('Touches ', 'Files ')
  assert.deepEqual(auditIssues([first]), [])
  const second = issue(2, 'docs/index.md', 'guide')
  second.history[0].body = second.history[0].body.replace('2-change', '1-change')
  assert.match(auditIssues([first, second]).join(), /duplicate branch.*overlaps #1/)
  first.labels[0].name = 'status: in review'
  first.history.push({ user: comment.user, body: 'Release: task/1-change' })
  assert.deepEqual(auditIssues([first, second]), [])
})

test('duplicate claims do not conflict with their own issue reservations', () => {
  const first = issue()
  first.history.push(issue().history[0])
  assert.deepEqual(auditIssues([first]), ['#1 duplicate active claims'])
})

test('missing commas invalidate issue and claim scopes without hiding overlaps', () => {
  for (const separator of [' ', '\t', '\r\n', '\n  ']) {
    const scope = 'docs/' + separator + 'src/editor/map.ts'
    const second = issue(2, scope, 'guide')
    const errors = auditIssues([issue(), second])
    assert.ok(errors.includes('#2 missing or invalid Touches'))
    assert.ok(errors.includes('#2 missing or invalid claim Touches'))
    assert.ok(errors.includes('#2 Touches overlaps #1'))
    second.body = '### Touches\n\n' + scope + '\n\n### Acceptance\nVerify behavior'
    assert.ok(auditIssues([second]).includes('#2 missing or invalid Touches'))
  }
})

test('a repeated claim field cannot hide a conflicting path', () => {
  const second = issue(2, 'docs/', 'guide')
  second.history[0].body = second.history[0].body.replace('docs/', 'docs/\nTouches: src/editor')
  assert.match(auditIssues([issue(), second]).join(), /invalid claim Touches.*overlaps #1/)
})

test('equivalent path separators do not hide overlapping files', () => {
  const first = issue(1, 'docs/team-workflow.md')
  for (const alias of ['docs//team-workflow.md', './docs///team-workflow.md', 'docs\\team-workflow.md']) {
    assert.match(auditIssues([first, issue(2, alias, 'guide')]).join(), /overlaps #1/)
  }
})

test('ready queue excludes claimed work, shared scopes, invalid leaves and blocked issues', () => {
  const active = issue(1)
  active.history[0].body += '\nTeam: delivery'
  const ready = (number, path, surface) => ({
    ...issue(number, path, surface),
    labels: [{ name: 'status: ready' }, { name: 'surface: ' + surface }],
    history: [],
  })
  const free = ready(2, 'docs/', 'guidance')
  const busy = ready(3, 'src/editor/a.ts', 'files')
  const shared = ready(4, 'src/map', 'canvas')
  const blocked = { ...free, number: 5, issue_dependencies_summary: { blocked_by: 1 } }
  const claimed = issue(6, 'tools/', 'tools')
  claimed.labels[0].name = 'status: ready'
  const all = [free, busy, shared, blocked, claimed, active]
  assert.deepEqual(readyIssues(all), [free])
  assert.deepEqual(auditIssues([active, free]), [])
  active.history.push({ user: active.history[0].user, body: 'Release: task/1-change' })
  active.labels[0].name = 'status: blocked'
  assert.deepEqual(readyIssues(all), [free, busy, shared])
})

test('work in review or missing an active claim stays out of the shortlist', () => {
  const busy = issue()
  busy.history = []
  const candidate = issue(2, 'src/editor/a.ts', 'inspector')
  candidate.history = []
  candidate.labels[0].name = 'status: ready'
  assert.deepEqual(readyIssues([busy, candidate]), [])
  busy.labels[0].name = 'status: in review'
  assert.deepEqual(readyIssues([candidate, busy]), [])
  busy.state = 'closed'
  assert.deepEqual(readyIssues([candidate, busy]), [candidate])
})

test('ready output lists available tasks while the audit reports unrelated errors', () => {
  const stdout = []
  const stderr = []
  const output = { stdout: { write: line => stdout.push(line) }, stderr: { write: line => stderr.push(line) } }
  const available = issue(9, 'docs/', 'guidance')
  available.labels[0].name = 'status: ready'
  available.title = 'Fix the guide'
  available.html_url = 'https://example.org/issues/9'
  available.history = []
  const broken = { ...issue(), history: [] }
  assert.equal(runAudit([available, broken], ['--ready'], output), 0)
  assert.deepEqual(stdout, ['#9 Fix the guide  https://example.org/issues/9\n'])
  assert.equal(runAudit([broken], ['--ready'], output), 0)
  assert.equal(stdout.at(-1), 'No available tasks.\n')
  assert.deepEqual(stderr, [])
  assert.equal(runAudit([broken], [], output), 1)
  assert.deepEqual(stderr, ['#1 missing active claim\n'])
  assert.equal(runAudit([available], [], output), 0)
  assert.match(stdout.at(-1), /0 findings/)
})

test('explains overlapping reservations without making tasks available', () => {
  const active = issue()
  const waiting = issue(2, 'src/editor/card.ts', 'files')
  waiting.history = []
  waiting.labels[0].name = 'status: ready'
  const review = issue(3, 'other', 'files')
  review.history = []
  review.labels[0].name = 'status: in review'
  const all = [waiting, active, review]
  const lines = []
  const output = { stdout: { write: line => lines.push(line) } }
  assert.equal(runAudit(all, ['--explain'], output, () => []), 0)
  assert.match(lines.join(''), /#2 held by #1 .*src\/editor/)
  assert.match(lines.join(''), /#2 held by #3 .*surface: files/)
  assert.deepEqual(readyIssues(all), [])
})

test('merged claims are hints only and ignore forks, other branches and newer claims', () => {
  const active = issue()
  active.history[0].created_at = '2026-12-20T12:00:00Z'
  const merged = { number: 42, headRefName: 'task/1-change', mergedAt: '2026-12-21T12:00:00Z', isCrossRepository: false }
  const lines = []
  const output = { stdout: { write: line => lines.push(line) } }
  const load = () => [merged, { ...merged, number: 43, isCrossRepository: true },
    { ...merged, number: 44, headRefName: 'task/1-other' }, { ...merged, number: 45, mergedAt: '2026-12-19T12:00:00Z' }]
  assert.equal(runAudit([active], ['--explain'], output, load), 0)
  assert.match(lines.join(''), /#1 .*#42/)
  assert.doesNotMatch(lines.join(''), /#4[345]/)
  assert.deepEqual(auditIssues([active]), [])
  assert.throws(() => runAudit([active], ['--explain'], output, () => { throw Error('unavailable') }), /unavailable/)
})

test('review hints require the complete task number and do not hide invalid work', () => {
  const review = issue(7)
  review.history = []
  review.labels[0].name = 'status: in review'
  const invalid = { ...issue(8), history: [] }
  const lines = []
  const stream = { write: line => lines.push(line) }
  const load = () => [{ number: 91, headRefName: 'task/70-other' }, { number: 92, headRefName: 'task/7-review' }]
  assert.equal(runAudit([review, invalid], ['--explain'], { stdout: stream, stderr: stream }, load), 1)
  assert.match(lines.join(''), /#7 .*#92/)
  assert.doesNotMatch(lines.join(''), /#91/)
  assert.match(lines.join(''), /#8 missing active claim/)
})
