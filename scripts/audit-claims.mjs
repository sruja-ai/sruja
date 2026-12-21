import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

export function readPages(endpoint, execute) {
  const output = execute('gh', [
    'api', '--method', 'GET', '--paginate', '--slurp', endpoint,
  ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return JSON.parse(output).flat()
}

export function readIssues(execute = execFileSync) {
  const root = 'repos/{owner}/{repo}/issues'
  return readPages(root + '?state=open&per_page=100', execute)
    .filter(issue => !issue.pull_request && issue.labels.some(label => label.name.startsWith('status:')))
    .map(issue => ({
      ...issue,
      history: issue.comments ? readPages(root + '/' + issue.number + '/comments?per_page=100', execute) : [],
    }))
}

function field(body, name) {
  const inline = body.match(new RegExp('^' + name + ':[ \\t]*(.*)$', 'im'))
  if (inline) return inline[1].trim()
  const section = body.split(new RegExp('^### ' + name + ':?[ \\t]*$', 'im'))[1]
  const value = section?.split(/^### /m)[0].trim()
  return value === '_No response_' ? '' : value || ''
}

export function paths(body) {
  const entries = []
  let reading = false
  for (const line of body.split(/\r?\n/)) {
    const start = line.match(/^(?:Touches:|### Touches:?(?=\s*$))(.*)$/i)
    if (start) {
      entries.push(start[1])
      reading = true
    } else if (/^(?:### |[\w -]+:)/.test(line)) {
      reading = false
    } else if (reading) {
      entries[entries.length - 1] += '\n' + line
    }
  }
  const parts = entries.flatMap(value => value.split(','))
  const invalid = entries.length !== 1 || parts.some(part => !part.trim() || /\s/.test(part.trim()))
  // Reserve recognizable paths even when a missing comma makes the list invalid.
  const files = parts.flatMap(part => part.trim().split(/\s+/)).map(path =>
    path.replace(/^`|`$/g, '').replace(/[\\/]+/g, '/').replace(/^\.\//, '').replace(/\/$/, ''),
  ).sort()
  return {
    files,
    invalid: invalid || files.some(path =>
      !path || path.startsWith('/') || /(^|\/)\.{1,2}(\/|$)|\*.+|^\*$/.test(path)),
  }
}

export function overlaps(left, right) {
  function covers(path, other) {
    return path.endsWith('*') ? other.startsWith(path.slice(0, -1))
      : other === path || other.startsWith(path + '/')
  }
  return covers(left, right) || covers(right, left)
}

export function activeClaims(history) {
  const claims = []
  // GitHub returns issue comments oldest first. A later reuse of a branch is a new claim.
  for (const comment of history) {
    const author = comment.user.login.toLowerCase()
    // Existing claims used whitespace between keys and values.
    const body = comment.body.trim()
      .replace(/^Unique branch[ \t]+/gim, 'Branch: ')
      .replace(/^Files[ \t]+/gim, 'Touches: ')
      .replace(/^(Team|Branch|Base SHA|Touches|Acceptance)[ \t]+/gim, '$1: ')
    const branch = body.match(/^Release: (\S+)$/)?.[1]
    const commentId = body.match(/^Release comment: (\d+)$/)?.[1]
    if (branch || commentId) {
      const index = claims.findIndex(claim => claim.author === author &&
        (commentId ? claim.commentId === commentId : claim.branch === branch))
      if (index >= 0) claims.splice(index, 1)
    } else if (/^Claimed by\b/i.test(body)) {
      claims.push({ author, body, claimedAt: comment.created_at, commentId: String(comment.id), branch: field(body, 'Branch'), paths: paths(body) })
    }
  }
  return claims
}

export function auditIssues(issues) {
  return inspectIssues(issues).errors
}

function conflict(candidate, reservation) {
  const surface = reservation.surfaces.find(label => candidate.surfaces.includes(label))
  if (surface) return surface
  return reservation.files.find(file => candidate.files.some(path => overlaps(path, file)))
}

export function readyIssues(issues) {
  const { candidates, reservations } = inspectIssues(issues)
  return candidates.filter(candidate => !reservations.some(other => conflict(candidate, other) !== undefined))
    .map(candidate => candidate.issue)
}

function recentMerges() {
  return JSON.parse(execFileSync('gh', [
    'pr', 'list', '--base', 'main', '--state', 'merged', '--limit', '100',
    '--json', 'number,headRefName,mergedAt,isCrossRepository',
  ], { encoding: 'utf8' }))
}

function explain(issues, output, merges) {
  const { candidates, reservations, errors } = inspectIssues(issues)
  const line = text => output.stdout.write(text + '\n')
  for (const candidate of candidates) {
    for (const other of reservations) {
      const reason = conflict(candidate, other)
      if (reason !== undefined) line(`#${candidate.issue.number} held by ${other.id} (${reason})`)
    }
  }
  // Only flag leads. A branch can be reused, and a merge may leave acceptance checks open.
  for (const { id, branch, claimedAt } of reservations) {
    const match = merges.find(pr => !pr.isCrossRepository && (branch
      ? pr.headRefName === branch && Date.parse(pr.mergedAt) >= Date.parse(claimedAt)
      : pr.headRefName.startsWith('task/' + id.slice(1) + '-')))
    if (match) line(`${id} check reservation after merged PR #${match.number}`)
  }
  for (const error of errors) output.stderr.write(error + '\n')
  line(`${candidates.length} ready candidates, ${reservations.length} reservations, ${errors.length} findings.`)
  return errors.length ? 1 : 0
}

function inspectIssues(issues) {
  const candidates = []
  const unavailable = []
  const errors = []
  const reservations = []
  for (const issue of issues) {
    if (issue.state === 'closed' || issue.pull_request) continue
    const id = '#' + issue.number
    const labels = issue.labels.map(label => label.name)
    const statuses = labels.filter(label => label.startsWith('status:'))
    const claims = activeClaims(issue.history)
    const eligible = statuses.some(status =>
      ['status: ready', 'status: in progress', 'status: in review'].includes(status))
    if (!statuses.length || (!eligible && !claims.length)) continue

    const previousErrors = errors.length
    const report = message => errors.push(id + ' ' + message)
    if (!eligible || statuses.length !== 1) report('blocked, queued or conflicting status')
    if (!['Task', 'Bug'].includes(issue.type?.name) || !issue.parent_issue_url ||
        issue.sub_issues_summary?.total !== 0) report('expected a Task or Bug leaf with a parent')
    if (issue.issue_dependencies_summary?.blocked_by !== 0) report('blocked or missing dependency summary')

    const surfaces = labels.filter(label => /^surface:\s*\S/.test(label))
    if (!surfaces.length) report('missing surface label')
    const scope = paths(issue.body || '')
    if (scope.invalid) report('missing or invalid Touches')
    if (!field(issue.body || '', 'Acceptance')) report('missing Acceptance')
    if (statuses.includes('status: in progress') && !claims.length) report('missing active claim')
    if (claims.length > 1) report('duplicate active claims')

    if (!claims.length && statuses.includes('status: ready') && errors.length === previousErrors) {
      candidates.push({ issue, files: scope.files, surfaces })
    }
    // A missing claim on active work is an error, never an invitation to edit those files.
    if (!claims.length && statuses.some(status => ['status: in progress', 'status: in review'].includes(status))) {
      unavailable.push({ id, surfaces, files: scope.files })
    }

    for (const claim of claims) {
      const { body, branch } = claim
      const handle = body.match(/^Claimed by @([\w-]+)\r?\n/)?.[1]
      if (handle?.toLowerCase() !== claim.author) report('missing or mismatched claimant')
      if (!/^\S+$/.test(branch)) report('missing or invalid Branch')
      if (!/^[a-f\d]{40}$/i.test(field(body, 'Base SHA'))) report('invalid Base SHA')
      if (!field(body, 'Acceptance')) report('missing claim Acceptance')
      if (claim.paths.invalid) report('missing or invalid claim Touches')
      if (claim.paths.files.join(',') !== scope.files.join(',')) report('claim Touches differ from issue')

      const files = [...new Set([...scope.files, ...claim.paths.files].filter(Boolean))]
      for (const other of reservations) {
        if (other.id === id) continue
        if (branch && branch === other.branch) report('duplicate branch with ' + other.id)
        const surface = surfaces.find(label => other.surfaces.includes(label))
        if (surface) report('shares ' + surface + ' with ' + other.id)
        for (const file of files) {
          const match = other.files.find(path => overlaps(file, path))
          if (match) report('Touches overlaps ' + other.id)
        }
      }
      reservations.push({ id, branch, claimedAt: claim.claimedAt, surfaces, files })
    }
  }
  return { errors, candidates, reservations: [...reservations, ...unavailable] }
}

export function runAudit(issues, args, output = process, loadMerges = recentMerges) {
  if (args.includes('--explain')) return explain(issues, output, loadMerges())
  if (args.includes('--ready')) {
    const ready = readyIssues(issues)
    for (const issue of ready) output.stdout.write(`#${issue.number} ${issue.title}  ${issue.html_url}\n`)
    if (!ready.length) output.stdout.write('No available tasks.\n')
    return 0
  }
  const errors = auditIssues(issues)
  for (const error of errors) output.stderr.write(error + '\n')
  output.stdout.write(`Checked ${issues.length} open issues with status labels, ${errors.length} findings.\n`)
  return errors.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runAudit(readIssues(), process.argv.slice(2))
}
