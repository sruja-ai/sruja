import { cpus } from 'node:os'
import { core } from '../src/packs/core/manifest.ts'
import { runRules } from '../src/rules/engine.ts'
import { sameDiagram } from '../src/state/history.ts'
import { benchmarkOptions, drawingOf, summary } from './benchmark-data.ts'

// npm run bench [-- --sizes 1000 --1500-edges --samples 10]
// npm run bench:canvas accepts the same options and measures rendering separately.

/** Milliseconds one call took. */
function timed(run: () => void): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

function writeLine(line: string): void {
  process.stdout.write(line + '\n')
}

const { sizes, samples, extraConnections } = benchmarkOptions(process.argv.slice(2))
const cpu = cpus()[0]?.model ?? 'unknown CPU'
writeLine(`Node ${process.version} on ${process.platform}/${process.arch}, ${cpu}, ${samples} samples after one warm-up.\n`)

/** The whole run and the commit comparison, the baseline #196 records before any cache. */
function wholeRun(): void {
  writeLine('| Blocks | Edges | Rule run median (ms) | Rule run p95 (ms) | Commit compare median (ms) | Commit compare p95 (ms) |')
  writeLine('| --- | --- | --- | --- | --- | --- |')

  for (const blocks of sizes) {
    const drawing = drawingOf(blocks, extraConnections)
    const rules: number[] = []
    const commits: number[] = []
    let failure: string | null = null
    try {
      sameDiagram(drawing, { ...drawing, nodes: [...drawing.nodes] })
      runRules(drawing, [core]) // warm-up: the packs and caches of the first run are not the edit's cost
    } catch (error) {
      failure = (error as Error).message
    }
    for (let sample = 0; sample < samples && failure === null; sample++) {
      try {
        rules.push(timed(() => void runRules(drawing, [core])))
      } catch (error) {
        failure = (error as Error).message
        break
      }
      // The commit path compares the gesture's model with the one it would replace (src/state/store.ts).
      const next = { ...drawing, nodes: [...drawing.nodes] }
      commits.push(timed(() => void sameDiagram(drawing, next)))
    }
    if (failure !== null) {
      process.exitCode = 1
      writeLine(`| ${blocks} | ${drawing.edges.length} | failed: ${failure} | — | — | — |`)
      continue
    }
    const rule = summary(rules)
    const commit = summary(commits)
    writeLine(`| ${blocks} | ${drawing.edges.length} | ${rule.median.toFixed(1)} | ${rule.p95.toFixed(1)} | ${commit.median.toFixed(2)} | ${commit.p95.toFixed(2)} |`)
  }
}

/**
 * One rule at a time, so a cost is named rather than averaged into the whole run. The findings
 * count matters beside the time: a rule that raises thousands spends it writing their words, not
 * walking the drawing, and the two are told apart only by reading both columns.
 */
function perRule(): void {
  writeLine('| Blocks | Rule | Findings | Median (ms) |')
  writeLine('| --- | --- | --- | --- |')
  for (const blocks of sizes) {
    const drawing = drawingOf(blocks, extraConnections)
    const rows: { id: string; findings: number; ms: number }[] = []
    for (const rule of core.rules ?? []) {
      const pack = { ...core, rules: [rule] }
      try {
        runRules(drawing, [pack]) // warm-up
        const times: number[] = []
        let findings = 0
        for (let sample = 0; sample < samples; sample++) {
          times.push(timed(() => void (findings = runRules(drawing, [pack]).length)))
        }
        rows.push({ id: rule.id, findings, ms: summary(times).median })
      } catch (error) {
        process.exitCode = 1
        rows.push({ id: rule.id, findings: -1, ms: Number.NaN })
        console.error(`${rule.id} at ${blocks} blocks failed: ${(error as Error).message}`)
      }
    }
    rows.sort((one, other) => other.ms - one.ms)
    for (const row of rows) writeLine(`| ${blocks} | ${row.id} | ${row.findings < 0 ? 'failed' : row.findings} | ${row.ms.toFixed(2)} |`)
  }
}

if (process.argv.includes('--by-rule')) perRule()
else wholeRun()
