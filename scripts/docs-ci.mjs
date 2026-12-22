import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// README.md is an input to src/packs/core/manifest.test.ts.
const guidance = new Set([
  'docs/agent-start.md',
  'docs/team-workflow.md',
  'docs/reviewer-rules.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
])

function isCommit(value) {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value)
}

function gitIn(cwd) {
  return (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' })
}

// Return only a verified commit range. Empty output keeps every full check enabled.
export function guidanceRange(eventName, event, run = gitIn(process.cwd())) {
  try {
    if (eventName !== 'pull_request') return ''
    const base = event.pull_request.base.sha
    const head = event.pull_request.head.sha
    if (!isCommit(base) || !isCommit(head)) return ''
    // A diverged base can rename a guide into a fixture that receives the edit on merge.
    if (run('merge-base', '--all', base, head).trim() !== base) return ''

    // Without rename detection a move includes a deletion, which requires full CI.
    const range = base + '..' + head
    const fields = run('diff', '--no-renames', '--name-status', '-z', range, '--').split('\0')
    if (fields.pop() !== '' || !fields.length) return ''
    for (let i = 0; i < fields.length; i += 2) {
      if (!['A', 'M'].includes(fields[i]) || !guidance.has(fields[i + 1])) return ''
    }
    return range
  } catch {
    return ''
  }
}

// GitHub reads one output line. Missing or malformed event data must keep full checks.
export function scopeOutput(env, cwd) {
  let range = ''
  if (env.GITHUB_EVENT_NAME === 'pull_request') {
    try {
      const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
      range = guidanceRange(env.GITHUB_EVENT_NAME, event, gitIn(cwd))
    } catch {
      return 'range=\n'
    }
  }
  return 'range=' + range + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(scopeOutput(process.env, process.cwd()))
}
