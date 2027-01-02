import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

const model = 'architecture/system.json'

export function relevant(path) {
  if (path === '.bun-version' || path === model || path === '.github/workflows/ci.yml' || path === 'scripts/architecture-evaluation.mjs') return true
  if (/^(server\/)?(package\.json|bun\.lock|firebase\.json|firestore\.rules|Dockerfile)$/.test(path)) return true
  if (path.startsWith('server/infra/')) return true
  return /^(?:(?:server|cli)\/)?src\/.+\.[cm]?[jt]sx?$/.test(path) &&
    !/\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(testing|__tests__)\//.test(path)
}

export function report(base, head, diagrams, diff) {
  const lines = [
    '## Architecture evaluation',
    '',
    `Advisory · test merge \`${head}\` against base \`${base}\``,
    '',
    diff.before.revision === diff.after.revision
      ? 'The model is unchanged. Check whether the changed code still follows the modeled flows.'
      : 'The model changed. Check the affected flows against the implementation.',
    '',
    '| Diagram | Advisory questions | Invariant questions | Unverified entries | Violated entries |',
    '| --- | ---: | ---: | ---: | ---: |',
  ]
  for (const { diagram, questions, blocking } of diagrams) {
    const advisory = questions.filter(q => q.kind === 'advisory').length
    const pending = blocking.filter(b => b.outcome === 'unverified').length
    const id = String(diagram ?? 'system').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
    lines.push(`| ${id} | ${advisory} | ${questions.length - advisory} | ${pending} | ${blocking.length - pending} |`)
  }
  lines.push('', 'Unverified entries need evidence. Counts describe the diagram, not production behavior.', '',
    `Questions on matched diagrams: added **${diff.added.length}**, settled **${diff.settled.length}**, left unverified **${diff.unverified.length}**, retained **${diff.kept.length}**.`, '')
  // Diagram names and question text come from the PR. Keep them inside indented code.
  // A renamed diagram appears only in lines, as a removal and addition.
  for (const key of ['lines', 'added', 'settled', 'unverified']) {
    const label = key === 'lines' ? 'change' : key
    for (const text of diff[key].slice(0, 10)) {
      lines.push(`    ${label}: ${text.replace(/\s+/g, ' ').slice(0, 240)}`)
    }
    if (diff[key].length > 10) lines.push(`    … ${diff[key].length - 10} more`)
  }
  lines.push('', 'Record any decision, test or remaining gap in the PR. Reproduce from the test merge with:', '',
    '    bun run --silent cli questions architecture/system.json',
    `    bun run --silent cli diff --base ${base} architecture/system.json`, '')
  return lines.join('\n')
}

export function evaluate(run) {
  // Check uses a depth-two checkout of the test merge. Disable rename detection to see removals.
  const base = run('git', ['rev-parse', 'HEAD^1']).trim()
  const files = run('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--'])
  if (!files.split('\0').some(relevant)) return ''
  const head = run('git', ['rev-parse', 'HEAD']).trim()
  const cli = (...args) => JSON.parse(run(process.execPath, ['cli/src/main.ts', ...args, '--json', model]))
  return report(base, head, cli('questions'), cli('diff', '--base', base))
}

if (import.meta.main) {
  const write = text => process.env.GITHUB_STEP_SUMMARY ? appendFileSync(process.env.GITHUB_STEP_SUMMARY, text) : console.log(text)
  try {
    const summary = evaluate((cmd, args) => execFileSync(cmd, args, {
      encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 20000, stdio: ['ignore', 'pipe', 'inherit'],
    }))
    if (summary) write(summary)
  } catch {
    write('## Architecture evaluation\n\nEvaluation unavailable. Check the step log and validate both versions of architecture/system.json.\n')
    process.exitCode = 1
  }
}
