import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { activeClaims, overlaps, paths, readIssues, readPages, readyIssues } from './audit-claims.mjs'

const root = 'repos/{owner}/{repo}'

function labels(issue) {
  return issue.labels.map(label => label.name)
}

function summary(issue) {
  const tags = labels(issue).filter(name => /^(priority|surface):/.test(name))
  return [`#${issue.number}`, issue.title, ...tags].join(' · ')
}

function priority(issue) {
  return Number(labels(issue).join(',').match(/priority: P(\d+)/)?.[1] ?? 99)
}

function pickupGroup(issue) {
  if (priority(issue) <= 1) return 0
  const surfaces = labels(issue).filter(name => name.startsWith('surface:'))
  const maintenance = surfaces.length > 0 &&
    surfaces.every(name => name === 'surface: ci' || name === 'surface: coordination')
  return maintenance && issue.issue_dependencies_summary.blocking === 0 ? 2 : 1
}

export function runTask(args, execute = execFileSync) {
  const [command, id] = args
  const pages = endpoint => readPages(root + endpoint, execute)
  if (command === 'context' && args.length === 2 && /^[1-9]\d*$/.test(id)) {
    const issue = JSON.parse(execute('gh', ['api', root + '/issues/' + id], { encoding: 'utf8' }))
    if (issue.pull_request) throw new Error('Expected an issue')
    const claims = issue.comments ? activeClaims(pages('/issues/' + id + '/comments?per_page=100')) : []
    const blockers = pages('/issues/' + id + '/dependencies/blocked_by?per_page=100')
    return [summary(issue), issue.html_url, issue.state, ...labels(issue).filter(name => name.startsWith('status:')),
      'Parent: ' + (issue.parent_issue_url?.replace('https://api.github.com/repos/', 'https://github.com/') || 'none'),
      ...blockers.filter(item => item.state === 'open').map(item => 'Blocked by: ' + item.html_url),
      ...claims.map(claim => `Claim: @${claim.author} ${claim.branch}`), issue.body].join('\n')
  }

  if (command !== 'next' || args.length !== 1) throw new Error('Usage: npm run task -- next | context NUMBER')
  const candidates = readyIssues(readIssues(execute))
  // One listing per open PR keeps path checks current without a shared cache.
  const files = pages('/pulls?state=open&per_page=100').flatMap(pr => {
    const changed = pages('/pulls/' + pr.number + '/files?per_page=100')
    if (changed.length >= 3000) throw new Error('Cannot verify all paths for PR #' + pr.number)
    return changed.flatMap(file => [file.filename, file.previous_filename].filter(Boolean))
  })
  return candidates
    .filter(issue => !paths(issue.body).files.some(path => files.some(file => overlaps(path, file))))
    .sort((a, b) => pickupGroup(a) - pickupGroup(b) || priority(a) - priority(b) ||
      b.issue_dependencies_summary.blocking - a.issue_dependencies_summary.blocking || a.number - b.number)
    .slice(0, 3).map(summary).join('\n') || 'No available tasks.'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(runTask(process.argv.slice(2)) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}
