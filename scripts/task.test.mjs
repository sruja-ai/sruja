import assert from 'node:assert/strict'
import { runTask } from './task.mjs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')

function issue(number) {
  return {
    number, title: 'Selected', state: 'open', type: { name: 'Task' },
    parent_issue_url: 'parent', sub_issues_summary: { total: 0 },
    issue_dependencies_summary: { blocked_by: 0, blocking: 0 },
    labels: [{ name: 'status: ready' }, { name: 'surface: canvas' }, { name: 'priority: P' + number }],
    body: `Touches: src/${number}/\nAcceptance: Verify recovery`, comments: 0,
  }
}

function github(responses) {
  return (tool, args) => {
    assert.equal(tool, 'gh')
    assert.equal(args[0], 'api')
    const endpoint = args.at(-1).replace('repos/{owner}/{repo}', '').split('?')[0]
    assert.ok(Object.hasOwn(responses, endpoint), endpoint)
    return JSON.stringify(args.includes('--paginate') ? [responses[endpoint]] : responses[endpoint])
  }
}

test('next ranks three eligible leaves and excludes both sides of a rename', () => {
  const issues = [6, 5, 4, 3, 2, 1].map(issue)
  const responses = {
    '/issues': issues, '/pulls': [{ number: 9 }],
    '/pulls/9/files': [{ filename: 'src/1/a', previous_filename: 'src/2/b' }],
  }
  const result = runTask(['next'], github(responses))
  assert.deepEqual(result.split('\n').map(line => line.slice(0, 2)), ['#3', '#4', '#5'])
  assert.doesNotMatch(result, /Acceptance/)
  responses['/pulls/9/files'] = Array(3000).fill({ filename: 'other' })
  assert.throws(() => runTask(['next'], github(responses)), /Cannot verify/)
})

test('context reads one issue and only shows active claims and open blockers', () => {
  const result = runTask(['context', '1'], github({
    '/issues/1': { ...issue(1), comments: 2,
      html_url: 'https://github.com/example/project/issues/1',
      parent_issue_url: 'https://api.github.com/repos/example/project/issues/42' },
    '/issues/1/comments': [
      { user: { login: 'owner' }, body: 'Claimed by @owner\nBranch: task/1' },
      { user: { login: 'owner' }, body: 'other discussion' },
    ],
    '/issues/1/dependencies/blocked_by': [
      { state: 'open', html_url: 'needed' }, { state: 'closed', html_url: 'finished' },
    ],
  }))
  assert.ok(result.includes('Parent: https://github.com/example/project/issues/42\n'))
  assert.match(result, /needed[\s\S]*@owner task\/1[\s\S]*Verify recovery/)
  assert.doesNotMatch(result, /finished|other discussion/)
  assert.throws(() => runTask(['context', '../'], github({})), /Usage/)
})

test('equal priorities favor more work unblocked, then the lower issue number', () => {
  const issues = [3, 2, 1].map(issue)
  for (const item of issues) item.labels.pop()
  issues[0].issue_dependencies_summary.blocking = 2
  const result = runTask(['next'], github({ '/issues': issues, '/pulls': [] }))
  assert.deepEqual(result.split('\n').map(line => line.slice(0, 2)), ['#3', '#1', '#2'])
})

test('next reports an empty shortlist and context rejects PRs', () => {
  const execute = github({ '/issues': [], '/pulls': [], '/issues/9': { pull_request: {} } })
  assert.equal(runTask(['next'], execute), 'No available tasks.')
  assert.throws(() => runTask(['context', '9'], execute), /Expected an issue/)
})

test('next keeps urgent work first and defers only routine maintenance', () => {
  const [urgent, ci, coordination, product, mixed] = [1, 2, 3, 4, 5].map(issue)
  for (const item of [urgent, ci, mixed]) item.labels[1].name = 'surface: ci'
  coordination.labels[1].name = 'surface: coordination'
  product.labels.pop()
  mixed.labels.push({ name: 'surface: playback' })
  const issues = [ci, coordination, product, mixed, urgent]
  const next = () => runTask(['next'], github({ '/issues': issues, '/pulls': [] }))
    .split('\n').map(line => line.split(' ')[0])
  assert.deepEqual(next(), ['#1', '#5', '#4'])
  ci.issue_dependencies_summary.blocking = 1
  assert.deepEqual(next(), ['#1', '#2', '#5'])
  issues.splice(3, 1)
  assert.deepEqual(next(), ['#1', '#2', '#4'])
})
