import { execFileSync } from 'node:child_process'

function readPages(endpoint, execute) {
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

function paths(body) {
  return field(body, 'Touches').split(',').map(path =>
    path.trim().replace(/^`|`$/g, '').replace(/^\.\//, '').replace(/\/$/, ''),
  ).sort()
}

function overlaps(left, right) {
  function covers(path, other) {
    return path.endsWith('*') ? other.startsWith(path.slice(0, -1))
      : other === path || other.startsWith(path + '/')
  }
  return covers(left, right) || covers(right, left)
}

function activeClaims(history) {
  const claims = []
  // GitHub returns issue comments oldest first. A later reuse of a branch is a new claim.
  for (const comment of history) {
    const author = comment.user.login.toLowerCase()
    // Existing claims used whitespace between keys and values.
    const body = comment.body.trim().replace(/^(Team|Branch|Base SHA|Touches|Acceptance)[ \t]+/gm, '$1: ')
    const release = body.match(/^Release: (\S+)$/)
    if (release) {
      const index = claims.findIndex(claim => claim.branch === release[1] && claim.author === author)
      if (index >= 0) claims.splice(index, 1)
    } else if (/^Claimed by\b/i.test(body)) {
      claims.push({ author, body, branch: field(body, 'Branch'), paths: paths(body) })
    }
  }
  return claims
}

export function auditIssues(issues) {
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

    const report = message => errors.push(id + ' ' + message)
    if (!eligible || statuses.length !== 1) report('blocked, queued or conflicting status')
    if (!['Task', 'Bug'].includes(issue.type?.name) || !issue.parent_issue_url ||
        issue.sub_issues_summary?.total !== 0) report('expected a Task or Bug leaf with a parent')
    if (issue.issue_dependencies_summary?.blocked_by !== 0) report('blocked or missing dependency summary')

    const teams = labels.filter(label => /^team: \S/.test(label))
    const surfaces = labels.filter(label => /^surface:\s*\S/.test(label))
    if (teams.length !== 1) report('expected one team label')
    if (!surfaces.length) report('missing surface label')
    const scope = paths(issue.body || '')
    if (scope.some(path => !path || path.startsWith('/') || /(^|\/)\.{1,2}(\/|$)|\*.+|^\*$/.test(path))) {
      report('missing or invalid Touches')
    }
    if (!field(issue.body || '', 'Acceptance')) report('missing Acceptance')
    if (statuses.includes('status: in progress') && !claims.length) report('missing active claim')
    if (claims.length > 1) report('duplicate active claims')

    for (const claim of claims) {
      const { body, branch } = claim
      const handle = body.match(/^Claimed by @([\w-]+)\r?\n/)?.[1]
      if (handle?.toLowerCase() !== claim.author) report('missing or mismatched claimant')
      if ('team: ' + field(body, 'Team') !== teams[0]) report('claim Team mismatch')
      if (!/^\S+$/.test(branch)) report('missing or invalid Branch')
      if (!/^[a-f\d]{40}$/i.test(field(body, 'Base SHA'))) report('invalid Base SHA')
      if (!field(body, 'Acceptance')) report('missing claim Acceptance')
      if (claim.paths.join(',') !== scope.join(',')) report('claim Touches differ from issue')

      const files = [...new Set([...scope, ...claim.paths].filter(Boolean))]
      for (const other of reservations) {
        if (branch && branch === other.branch) report('duplicate branch with ' + other.id)
        const surface = surfaces.find(label => other.surfaces.includes(label))
        if (surface) report('shares ' + surface + ' with ' + other.id)
        for (const file of files) {
          const match = other.files.find(path => overlaps(file, path))
          if (match) report('Touches overlaps ' + other.id)
        }
      }
      reservations.push({ id, branch, surfaces, files })
    }
  }
  return errors
}

if (import.meta.main) {
  const issues = readIssues()
  const errors = auditIssues(issues)
  for (const error of errors) console.error(error)
  process.stdout.write(`Checked ${issues.length} open issues with status labels, ${errors.length} findings.\n`)
  if (errors.length) process.exitCode = 1
}
