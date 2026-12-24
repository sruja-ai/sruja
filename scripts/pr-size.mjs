// Counts the lines a pull request changes outside tests and generated files. It warns above 300
// and fails above 400, unless the pull request carries the label a maintainer adds to allow it.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const WARN_ABOVE = 300
export const FAIL_ABOVE = 400
export const SIZE_ALLOWED_LABEL = 'size: allowed'
/** Pull requests opened before the limit was agreed are reported and never fail. */
export const ENFORCED_FROM = '2026-12-24T09:00:00Z'

const TESTS = [
  /\.test\.(ts|tsx|mjs)$/,
  /^scripts\/smoke-[^/]+\.mjs$/,
  /^server\/test\//,
  /^(src|cli\/src|server\/src)\/testing\//,
]
// Browser walks, their seed data and test helpers whose names no pattern above covers. Exact paths, so that
// a product file with a similar name still counts.
const TEST_FILES = new Set([
  'scripts/phase3-acceptance.mjs',
  'scripts/phase4-acceptance.mjs',
  'scripts/phase5-acceptance.mjs',
  'scripts/phase4-seed.mjs',
  'scripts/perf-seed.mjs',
  'server/scripts/smoke.ts',
  'src/challenges/solutions.testing.ts',
])
const GENERATED = new Set([
  'package-lock.json',
  'server/package-lock.json',
  'CHANGELOG.md',
  '.release-please-manifest.json',
  'src/model/schema.json',
])

const isCounted = (path) =>
  !GENERATED.has(path) && !TEST_FILES.has(path) && !TESTS.some((pattern) => pattern.test(path))

/**
 * Returns the counted files of `git diff --numstat -z -M`, largest first. A rename counts only the
 * lines edited in it, and a binary file counts none. Throws when the output cannot be read.
 */
export function countedFiles(numstat) {
  const fields = numstat.split('\0')
  if (fields.pop() !== '') throw new Error('The list of changed files is incomplete.')
  const files = []
  while (fields.length > 0) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(fields.shift())
    if (!match) throw new Error('The list of changed files cannot be read.')
    let path = match[3]
    if (path === '') {
      // A rename leaves the path empty and gives the old and the new one in the next two fields.
      const from = fields.shift()
      path = fields.shift()
      if (!from || !path) throw new Error('A renamed file has no path.')
      // Moving product code to a test path must not hide the lines edited on the way.
      if (isCounted(from)) path = isCounted(path) ? path : from
    }
    const lines = match[1] === '-' ? 0 : Number(match[1]) + Number(match[2])
    if (lines > 0 && isCounted(path)) files.push({ path, lines })
  }
  return files.sort((a, b) => b.lines - a.lines)
}

/** Returns whether the pull request passes, and the annotation to show: none, a notice, a warning or an error. */
export function sizeVerdict({ lines, labels, createdAt }) {
  const size = `${lines} changed lines outside tests and generated files`
  if (lines <= WARN_ABOVE) return { ok: true, level: null, message: `${size}.` }
  if (lines <= FAIL_ABOVE) {
    return { ok: true, level: 'warning', message: `${size}. Stop here and split what is left: the limit is ${FAIL_ABOVE}.` }
  }
  if (labels.includes(SIZE_ALLOWED_LABEL)) {
    return { ok: true, level: 'notice', message: `${size}, over the limit of ${FAIL_ABOVE}. Allowed by the "${SIZE_ALLOWED_LABEL}" label.` }
  }
  if (Date.parse(createdAt) < Date.parse(ENFORCED_FROM)) {
    return { ok: true, level: 'notice', message: `${size}, over the limit of ${FAIL_ABOVE}. Opened before the limit applied.` }
  }
  return {
    ok: false,
    level: 'error',
    message: `${size}, over the limit of ${FAIL_ABOVE}. Split it. If it cannot be split sensibly, ask a maintainer to add the "${SIZE_ALLOWED_LABEL}" label.`,
  }
}

function checkPullRequest(eventPath, cwd) {
  const { pull_request: pull } = JSON.parse(readFileSync(eventPath, 'utf8'))
  const range = `${pull.base.sha}...${pull.head.sha}`
  const numstat = execFileSync('git', ['diff', '--numstat', '-z', '-M', range, '--'], {
    cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  })
  const files = countedFiles(numstat)
  const lines = files.reduce((sum, file) => sum + file.lines, 0)
  const verdict = sizeVerdict({ lines, labels: pull.labels.map((label) => label.name), createdAt: pull.created_at })
  // A path is text from the pull request, so JSON quoting keeps a line break in it from starting a workflow command.
  const report = files.slice(0, 15).map((file) => `${String(file.lines).padStart(6)}  ${JSON.stringify(file.path)}`)
  if (files.length > 15) report.push(`        and ${files.length - 15} more`)
  report.push(verdict.level ? `::${verdict.level} title=Pull request size::${verdict.message}` : verdict.message)
  return { ok: verdict.ok, report: report.join('\n') + '\n' }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ok, report } = checkPullRequest(process.env.GITHUB_EVENT_PATH, process.cwd())
  process.stdout.write(report)
  if (!ok) process.exitCode = 1
}
