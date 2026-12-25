import { cpus } from 'node:os'
import { deltaBetween } from '../src/io/reviewDelta.ts'
import type { Model, ModelNode } from '../src/model/types.ts'
import { core } from '../src/packs/core/manifest.ts'
import { runRules } from '../src/rules/engine.ts'
import { sameDiagram } from '../src/state/history.ts'
import { benchmarkOptions, drawingOf, summary } from './benchmark-data.ts'

// npm run bench [-- --sizes 1000 --1500-edges --samples 10]
// npm run bench:canvas accepts the same options and measures rendering separately.
// npm run bench -- --group-owner --sizes 1000,5000,10000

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

function groupOwnerChange(): void {
  writeLine('| Unrelated blocks | Group owner change median (ms) | p95 (ms) |')
  writeLine('| --- | --- | --- |')
  for (const blocks of sizes) {
    const group: ModelNode = { id: 'group', type: 'group', name: 'Group', props: {}, about: { owner: 'Sales' } }
    const child: ModelNode = { id: 'child', type: 'service', name: 'Child', props: {}, parent: group.id }
    const unrelated = Array.from({ length: blocks }, (_, at): ModelNode => ({
      id: `s${at}`, type: 'service', name: `Service ${at}`, props: {},
    }))
    const before: Model = { version: 1, nodes: [group, child, ...unrelated], edges: [], layout: {}, dismissed: [], packs: [] }
    const after = { ...before, nodes: [{ ...group, about: { owner: 'Finance' } }, child, ...unrelated] }
    const run = () => deltaBetween(before, after, []).ownership
    const expected = 'group "Group" changed owner to "Finance". 1 block changed owner'
    const ownership = run()
    if (ownership.length !== 1 || ownership[0] !== expected) throw new Error(`Unexpected ownership summary: ${ownership.join(', ')}`)
    const times = Array.from({ length: samples }, () => timed(run))
    const { median, p95 } = summary(times)
    writeLine(`| ${blocks} | ${median.toFixed(2)} | ${p95.toFixed(2)} |`)
  }
}

/** Measure each edit from the same starting point, excluding construction of the next model from both measurements. */
function editCosts(): void {
  writeLine('| Blocks | Edges | Edit | Full review median / p95 (ms) | History comparison median / p95 (ms) |')
  writeLine('| --- | --- | --- | --- | --- |')
  for (const blocks of sizes) {
    const base = drawingOf(blocks, extraConnections)
    const cases: [string, Model][] = [
      ['Rename first service', { ...base, nodes: base.nodes.map((node, i) => i === 0 ? { ...node, name: 'Service A1' } : node) }],
      ['Reset all retries', { ...base, edges: base.edges.map(edge => ({ ...edge, props: { ...edge.props, retries: 0 } })) }],
    ]
    for (const [edit, changed] of cases) {
      if (sameDiagram(base, changed)) continue
      const review: number[] = []
      const history: number[] = []
      runRules(changed, [core])
      for (let i = 0; i < samples; i++) {
        history.push(timed(() => void sameDiagram(base, changed)))
        review.push(timed(() => void runRules(changed, [core])))
      }
      const pair = (times: number[]) => {
        const { median, p95 } = summary(times)
        return median.toFixed(2) + ' / ' + p95.toFixed(2)
      }
      writeLine(`| ${blocks} | ${base.edges.length} | ${edit} | ${pair(review)} | ${pair(history)} |`)
    }
  }
}

if (process.argv.includes('--edits')) editCosts()
else if (process.argv.includes('--group-owner')) groupOwnerChange()
else if (process.argv.includes('--by-rule')) perRule()
else wholeRun()
