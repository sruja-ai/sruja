import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { core } from '../src/packs/core/manifest.ts'
import { changeSummaryOf } from '../src/io/changeSummary.ts'
import { runRules } from '../src/rules/engine.ts'
import { findingKey } from '../src/rules/types.ts'
import { parseModel } from '../src/model/validate.ts'
import type { Model } from '../src/model/types.ts'

/*
 * The architecture comparison as a local command (roadmap #177): the same questions the browser asks,
 * said as Markdown a pull request or a job summary can carry. Advisory by default — findings never
 * block a merge unless the team names the exact ones that must. It runs with no account, no hosted
 * service and no network: two files, read here.
 *
 *   node scripts/compare-diagrams.ts --base main.json --head branch.json [--output job-summary.md] [--fail-on <key>…]
 *
 * Exit codes: 0 nothing to fail on (findings are advisory); 1 a named `--fail-on` finding is new;
 * 2 the input could not be read — which is a different thing from a question worth answering.
 */

/** What comparing two files gives: the summary and the findings that are new, or what was wrong with the input. */
export type CompareResult = { ok: true; summary: string; newFindingKeys: string[] } | { ok: false; error: string }

/** Reads one file's text as a diagram, the way opening a file in the browser does. */
async function readDiagram(text: string): Promise<{ ok: true; model: Model } | { ok: false; error: string }> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return { ok: false, error: `is not JSON a browser could open: ${(error as Error).message}` }
  }
  const opened = await parseModel(raw, [core])
  if (!opened.ok) return { ok: false, error: opened.errors.slice(0, 5).join('; ') }
  return { ok: true, model: opened.model }
}

/** Compares two diagram files' text: the summary a pull request carries, and the finding keys that are new since the base. */
export async function compareDiagramFiles(baseText: string, headText: string): Promise<CompareResult> {
  const base = await readDiagram(baseText)
  if (!base.ok) return { ok: false, error: `The base file ${base.error}` }
  const head = await readDiagram(headText)
  if (!head.ok) return { ok: false, error: `The head file ${head.error}` }

  const summary = changeSummaryOf(base.model, head.model, [core], { includeDecisions: true, forCommand: true })
  const beforeKeys = new Set(runRules(base.model, [core]).map(findingKey))
  const newFindingKeys = runRules(head.model, [core]).map(findingKey).filter((key) => !beforeKeys.has(key))
  return { ok: true, summary, newFindingKeys }
}

/** The report the command prints or writes: the summary, then the new findings as data — escaped, since a
    block id comes from the file and travels through Markdown. */
export function reportOf(result: { summary: string; newFindingKeys: string[] }, failed: readonly string[]): string {
  const escape = (text: string): string => text.replace(/([\\`*_[\]<>#|])/g, '\\$1')
  const said = result.newFindingKeys.length === 0 ? 'none' : result.newFindingKeys.map(escape).join(', ')
  const named = failed.length > 0 ? `\n\nFindings the team named as blocking: ${failed.map(escape).join(', ')}.` : ''
  return [result.summary, '', `New findings: ${said}.${named}`].join('\n')
}

/** The flags the command takes; anything else is named as not understood, not dropped. */
export function parseArgs(argv: readonly string[]): { base: string; head: string; failOn: string[]; unknowns: string[]; output?: string } {
  let base: string | undefined
  let head: string | undefined
  let output: string | undefined
  const failOn: string[] = []
  const unknowns: string[] = []
  for (let at = 0; at < argv.length; at++) {
    const flag = argv[at]
    if (flag === undefined) continue
    if (flag === '--base') base = argv[++at]
    else if (flag === '--head') head = argv[++at]
    else if (flag === '--output') output = argv[++at]
    else if (flag === '--fail-on') {
      const value = argv[++at]
      if (value !== undefined) failOn.push(value)
    } else {
      unknowns.push(flag)
      // An unknown flag's value, if it took one, goes with it and is not mistaken for a position.
      const next = argv[at + 1]
      if (next !== undefined && !next.startsWith('--')) at++
    }
  }
  return { base: base ?? '', head: head ?? '', failOn, unknowns, ...(output !== undefined ? { output } : {}) }
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv)
  for (const unknown of args.unknowns) console.error(`compare-diagrams: the flag "${unknown}" is not one of this command's; it was left out.`)
  if (args.base === '' || args.head === '') {
    console.error('Usage: node scripts/compare-diagrams.ts --base <file> --head <file> [--output <file>] [--fail-on <finding-key>…]')
    return 2
  }
  let baseText: string
  let headText: string
  try {
    baseText = await readFile(args.base, 'utf8')
    headText = await readFile(args.head, 'utf8')
  } catch (error) {
    console.error(`compare-diagrams: could not read the files: ${(error as Error).message}`)
    return 2
  }
  const result = await compareDiagramFiles(baseText, headText)
  if (!result.ok) {
    console.error(`compare-diagrams: ${result.error}`)
    return 2
  }
  const failed = args.failOn.filter((key) => result.newFindingKeys.includes(key))
  const report = reportOf(result, failed)
  if (args.output !== undefined) {
    await writeFile(args.output, report)
    console.log(`Wrote ${args.output}`)
  } else {
    console.log(report)
  }
  if (failed.length > 0) {
    console.error(`compare-diagrams: named findings are new: ${failed.join(', ')}`)
    return 1
  }
  return 0
}

// Run as a command when called as one; the tests import the functions instead.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code
  })
}
