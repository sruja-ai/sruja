import { cpus } from 'node:os'
import { core } from '../src/packs/core/manifest.ts'
import { runRules } from '../src/rules/engine.ts'
import { sameDiagram } from '../src/state/history.ts'
import type { Model, ModelEdge, ModelNode } from '../src/model/types.ts'

/*
 * The baseline measurements #196 asks for before any incremental rule evaluation is built: how long
 * a full run of the rules takes on a drawing of a given size, and how long the commit path's own
 * comparison takes, kept apart from drawing and from history. It records numbers; it does not fail
 * on them, since no budget has been agreed yet.
 *
 *   node scripts/benchmark-review.ts [--sizes 100,1000,5000] [--samples 10]
 *
 * Rendering is not measured here: it needs a browser, and the smoke run (`npm run smoke:perf`)
 * is where its margins are recorded.
 */

const CORE = { id: core.id, version: core.version }

/** One service block on a grid, as a saved diagram keeps one. */
function service(id: string): ModelNode {
  return { id, type: 'service', name: `Service ${id}`, props: { instances: 2 } }
}

/**
 * A drawing of `blocks` services in rows, each joined to the one before it along its row and to the
 * head of the row above: enough shape for path rules to walk, without a fully connected graph.
 */
function drawingOf(blocks: number): Model {
  const nodes = Array.from({ length: blocks }, (_, at) => service(`s${at + 1}`))
  const layout = Object.fromEntries(nodes.map((node, at) => [node.id, { x: (at % 20) * 240, y: Math.floor(at / 20) * 120, w: 200, h: 64 }]))
  const edges: ModelEdge[] = []
  for (let at = 1; at < nodes.length; at++) {
    const from = nodes[at - 1]!.id
    const to = nodes[at]!.id
    edges.push({ id: `e${at}`, from, to, props: { call: 'sync', timeoutMs: 1000, retries: at % 4 } })
    // A second path back to the row above, so the graph is not one line and the walks branch.
    if (at > 20 && at % 3 === 0) edges.push({ id: `c${at}`, from: to, to: nodes[at - 21]!.id, props: { call: 'sync', timeoutMs: 800 } })
  }
  return { version: 1, nodes, edges, layout, dismissed: [], packs: [CORE] }
}

/** Milliseconds one call took. */
function timed(run: () => void): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

/** The median and the 95th percentile (nearest rank) of the samples, in milliseconds. */
function summary(samples: readonly number[]): { median: number; p95: number } {
  const sorted = [...samples].sort((one, other) => one - other)
  const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))] ?? 0
  return { median: at(0.5), p95: at(0.95) }
}

function argOf(name: string, fallback: string): string {
  const at = process.argv.indexOf(name)
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback)
}

const sizes = argOf('--sizes', '100,1000,5000')
  .split(',')
  .map((one) => Number(one.trim()))
  .filter((one) => Number.isInteger(one) && one > 0)
const samples = Number(argOf('--samples', '10'))

const cpu = cpus()[0]?.model ?? 'unknown CPU'
console.log(`Node ${process.version} on ${process.platform}/${process.arch}, ${cpu}, ${samples} samples after one warm-up.\n`)

/** The whole run and the commit comparison, the baseline #196 records before any cache. */
function wholeRun(): void {
  console.log('| Blocks | Edges | Rule run median (ms) | Rule run p95 (ms) | Commit compare median (ms) |')
  console.log('| --- | --- | --- | --- | --- |')

  for (const blocks of sizes) {
    const drawing = drawingOf(blocks)
    const rules: number[] = []
    const commits: number[] = []
    let failure: string | null = null
    try {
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
      console.log(`| ${blocks} | ${drawing.edges.length} | failed: ${failure} | — | — |`)
      continue
    }
    const rule = summary(rules)
    const commit = summary(commits)
    console.log(`| ${blocks} | ${drawing.edges.length} | ${rule.median.toFixed(1)} | ${rule.p95.toFixed(1)} | ${commit.median.toFixed(2)} |`)
  }
}

/**
 * One rule at a time, so a cost is named rather than averaged into the whole run. The findings
 * count matters beside the time: a rule that raises thousands spends it writing their words, not
 * walking the drawing, and the two are told apart only by reading both columns.
 */
function perRule(): void {
  console.log('| Blocks | Rule | Findings | Median (ms) |')
  console.log('| --- | --- | --- | --- |')
  for (const blocks of sizes) {
    const drawing = drawingOf(blocks)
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
        rows.push({ id: rule.id, findings: -1, ms: Number.NaN })
        console.error(`${rule.id} at ${blocks} blocks failed: ${(error as Error).message}`)
      }
    }
    rows.sort((one, other) => other.ms - one.ms)
    for (const row of rows) console.log(`| ${blocks} | ${row.id} | ${row.findings < 0 ? 'failed' : row.findings} | ${row.ms.toFixed(2)} |`)
  }
}

if (process.argv.includes('--by-rule')) perRule()
else wholeRun()
