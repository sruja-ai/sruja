// Run npm run budget after vite build. Supply BUDGET_BASELINE to compare
// startup chunks with another dist directory built under the same settings.
// Absolute caps always apply, including when no comparison was requested.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const BUDGET_FILE = new URL('bundle-budget.json', import.meta.url)
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = resolve(ROOT, process.argv[2] ?? 'dist')

const fmt = (n) => n.toLocaleString('en-US')

const { chunks, maxGzipGrowthBytes } = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'))
function readBuild(dir) {
  let assetNames
  try {
    assetNames = readdirSync(join(dir, 'assets'))
  } catch {
    console.error(`no build in ${dir} — run "npm run build" first, then "npm run budget"`)
    process.exit(1)
  }
  // The entry chunk is the one index.html loads. That the file the pattern found is that one is
  // checked, not assumed: a rename in the build would otherwise let a budget quietly guard nothing.
  const indexHtmlPath = join(dir, 'index.html')
  if (!existsSync(indexHtmlPath)) {
    console.error(`no index.html in ${dir} — run "npm run build" first, then "npm run budget"`)
    process.exit(1)
  }
  const indexHtml = readFileSync(indexHtmlPath, "utf8")
  return { dir, assetNames, indexHtml }
}

function measure({ dir, assetNames, indexHtml }, chunk) {
  const matches = assetNames.filter((name) => new RegExp(chunk.pattern).test(name))
  if (matches.length !== 1) {
    console.error(
      `${chunk.name}: the pattern ${chunk.pattern} matches ${matches.length} files in ${dir}/assets` +
        (matches.length === 0 ? '' : ` (${matches.join(', ')})`) +
        ' — a budget needs exactly one file to guard.',
    )
    process.exit(1)
  }
  const file = matches[0]
  if (chunk.loadedByIndexHtml && !indexHtml.includes(file)) {
    console.error(`${chunk.name}: ${file} matched, but index.html does not load it.`)
    process.exit(1)
  }
  const raw = readFileSync(join(dir, 'assets', file))
  return { file, rawBytes: raw.length, gzipBytes: gzipSync(raw).length }
}

const current = readBuild(DIST)
const baseline = process.env.BUDGET_BASELINE ? readBuild(process.env.BUDGET_BASELINE) : null
let overGates = 0
for (const chunk of chunks) {
  const { file, rawBytes, gzipBytes } = measure(current, chunk)
  console.log(`${chunk.name}${chunk.warnOnly ? ' (warn-only)' : ''} — ${file}`)
  const gates = [
    ['raw', rawBytes, chunk.maxRawBytes],
    ['gzip', gzipBytes, chunk.maxGzipBytes],
  ]
  if (baseline && chunk.loadedByIndexHtml && !chunk.warnOnly) {
    const previous = measure(baseline, chunk)
    gates.push(['gzip growth', gzipBytes - previous.gzipBytes, maxGzipGrowthBytes])
  }
  for (const [what, bytes, budget] of gates) {
    const spare = budget - bytes
    const verdict =
      spare >= 0
        ? `ok, ${fmt(spare)} B to spare`
        : `${fmt(-spare)} B OVER${chunk.warnOnly ? ' — reported, not failed' : ''}`
    console.log(`  ${what}  ${fmt(bytes).padStart(9)} / ${fmt(budget).padStart(9)} B  ${verdict}`)
    if (spare < 0 && !chunk.warnOnly) overGates += 1
  }
}

if (overGates > 0) {
  console.log(
    `${overGates} budget${overGates === 1 ? '' : 's'} exceeded: split the chunk, or raise the ` +
      `budget in scripts/bundle-budget.json only if the growth is accepted.`,
  )
  process.exitCode = 1
} else {
  const warnOnly = chunks.filter((chunk) => chunk.warnOnly).length
  console.log(
    `${chunks.length} chunk${chunks.length === 1 ? '' : 's'} within budget` +
      (warnOnly === 0 ? '' : ` (${warnOnly} warn-only)`),
  )
}
