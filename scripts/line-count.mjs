// Lists the non-test source files (src/, server/src/) over the 400-line rule, longest first, as a
// report: the debt that already exists never fails this script. The ratchet is the one gate — a
// file that was under the limit and goes over it (one not in scripts/line-count-baseline.json)
// exits non-zero, so CI blocks new debt while the files the baseline names are paid down. Without
// the baseline every known file would gate too, which the issue rules out ("report, do not
// block").
// Run with "npm run lines".
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const LIMIT = 400
const SOURCE_DIRS = ['src', 'server/src']
const BASELINE_FILE = new URL('line-count-baseline.json', import.meta.url)

const isSource = (name) => /\.(ts|tsx)$/.test(name) && !name.includes('.test.')
// Builds and installs live inside the tree on a developer machine; neither holds source to count.
const isSkippedDir = (name) => name === 'node_modules' || name === 'dist'

// A line is what a newline ends; a final line left without its newline still counts.
function countLines(file) {
  const lines = readFileSync(file, 'utf8').split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines.length
}

function collect(dir, prefix = '') {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (!isSkippedDir(entry.name)) files.push(...collect(join(dir, entry.name), relative))
    } else if (entry.isFile() && isSource(entry.name)) {
      files.push({ path: relative, lines: countLines(join(dir, entry.name)) })
    }
  }
  return files
}

const baseline = new Set(JSON.parse(readFileSync(BASELINE_FILE, 'utf8')))
const over = SOURCE_DIRS
  .flatMap((dir) => collect(join(fileURLToPath(new URL('..', import.meta.url)), dir), dir))
  .filter((file) => file.lines > LIMIT)
  .sort((a, b) => b.lines - a.lines)

for (const file of over) {
  const marker = baseline.has(file.path) ? '' : '  NEW OVERSHOOT (not in the baseline)'
  console.log(`${String(file.lines).padStart(5)}  ${file.path}${marker}`)
}
console.log(
  `${over.length} file${over.length === 1 ? '' : 's'} over ${LIMIT} lines` +
    (over.length === 0 ? ' — nothing to report' : ''),
)

const recovered = [...baseline].filter((path) => !over.some((file) => file.path === path))
for (const path of recovered) {
  console.log(`under the limit again, prune it from the baseline: ${path}`)
}

// The ratchet: the report above is informational, this is the only teeth the check has.
const newOvershoots = over.filter((file) => !baseline.has(file.path))
if (newOvershoots.length > 0) {
  console.log(
    `${newOvershoots.length} new overshoot${newOvershoots.length === 1 ? '' : 's'}: split ` +
      `them under ${LIMIT} lines, or add them to the baseline only if the debt is accepted.`,
  )
  process.exitCode = 1
}
