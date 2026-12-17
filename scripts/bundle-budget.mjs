// Holds the chunks named in scripts/bundle-budget.json to their byte budgets, read off the build
// in dist/ after "vite build". The budgets are the sizes today's build makes plus ~15% headroom —
// a warning threshold, not a target no change could meet (issue #162). The gzip size is what
// node:zlib's gzipSync (at its default level, what a server's on-the-fly gzip does) makes of the
// file. A chunk over its budget fails the run; one marked warnOnly (elkjs, lazy-loaded from
// src/model/tidy.ts, so never a startup cost) is only reported. Run with "npm run budget" after a
// build; CI runs it on the build its check step already made. An argument names another build
// directory, the way the smoke scripts build into their own.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const BUDGET_FILE = new URL('bundle-budget.json', import.meta.url)
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, process.argv[2] ?? 'dist')

const fmt = (n) => n.toLocaleString('en-US')

const { chunks } = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'))
let assetNames
try {
  assetNames = readdirSync(join(DIST, 'assets'))
} catch {
  console.error(`no build in ${DIST} — run "npm run build" first, then "npm run budget"`)
  process.exit(1)
}
// The entry chunk is the one index.html loads. That the file the pattern found is that one is
// checked, not assumed: a rename in the build would otherwise let a budget quietly guard nothing.
const indexHtmlPath = join(DIST, "index.html")
if (!existsSync(indexHtmlPath)) {
  console.error(`no index.html in ${DIST} — run "npm run build" first, then "npm run budget"`)
  process.exit(1)
}
const indexHtml = readFileSync(indexHtmlPath, "utf8")

let overGates = 0
for (const chunk of chunks) {
  const matches = assetNames.filter((name) => new RegExp(chunk.pattern).test(name))
  if (matches.length !== 1) {
    console.error(
      `${chunk.name}: the pattern ${chunk.pattern} matches ${matches.length} files in dist/assets` +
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
  const raw = readFileSync(join(DIST, 'assets', file))
  const rawBytes = raw.length
  const gzipBytes = gzipSync(raw).length

  console.log(`${chunk.name}${chunk.warnOnly ? ' (warn-only)' : ''} — ${file}`)
  for (const [what, bytes, budget] of [
    ['raw', rawBytes, chunk.maxRawBytes],
    ['gzip', gzipBytes, chunk.maxGzipBytes],
  ]) {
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
