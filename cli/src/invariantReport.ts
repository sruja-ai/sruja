import { readFile, readdir } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nodeRegistry } from './packs.ts'
import { revisionOf } from './readInput.ts'
import { reviewDiagram } from './review.ts'

/*
 * The labelled corpus and the report made from it. The labels say what each invariant should find,
 * by target and outcome, with a reason; the report scores the rules against them and records what
 * the twenty drawings and the trap now do. It is generated, never edited by hand.
 */

/** One invariant finding: the rule, what it is about, and how it came out. */
export type InvariantFinding = { invariant: string; target: string; outcome: 'violated' | 'unverified' }

type CorpusCase = {
  id: string
  source: 'known fault' | 'valid control' | 'ambiguous' | 'trap'
  rationale: string
  diagram?: Record<string, unknown>
  diagramFile?: string
  expect: InvariantFinding[]
}

type Corpus = { version: number; labelledBy: string; reviewNote: string; cases: CorpusCase[] }

/**
 * Labels made by someone other than the rules' author, by case: kept in their own file so the two
 * passes stay apart. `reviewer` says whether a person or an agent made the pass, since only a
 * person's labels are the independent validation #197 asks for.
 */
type IndependentLabels = { labelledBy: string; reviewer?: 'human' | 'agent'; note?: string; expect: Record<string, InvariantFinding[]> }

export const ROOT_URL = new URL('../../', import.meta.url)
export const CORPUS_PATH = fileURLToPath(new URL('../../src/testing/corpus/invariants.json', import.meta.url))
export const INDEPENDENT_PATH = fileURLToPath(new URL('../../src/testing/corpus/independent-labels.json', import.meta.url))
export const REPORT_PATH = new URL('../../docs/evaluation/invariants.md', import.meta.url)

const OUTCOMES = ['violated', 'unverified'] as const

function unique(findings: readonly InvariantFinding[]): InvariantFinding[] {
  const seen = new Map<string, InvariantFinding>()
  for (const finding of findings) seen.set(`${finding.invariant}:${finding.target}:${finding.outcome}`, finding)
  return [...seen.values()].sort((a, b) => said(a).localeCompare(said(b)))
}

export function said(finding: InvariantFinding): string {
  return `${finding.invariant}@${finding.target} (${finding.outcome})`
}
async function readCorpus(): Promise<Corpus> {
  const corpus = JSON.parse(await readFile(CORPUS_PATH, 'utf8')) as Corpus
  return corpus
}

/** The independent labels, when a pass other than the author's has recorded any. */
async function readIndependent(): Promise<IndependentLabels | undefined> {
  try {
    return JSON.parse(await readFile(INDEPENDENT_PATH, 'utf8')) as IndependentLabels
  } catch (error) {
    // Nothing recorded is no labels; a file that is there but unreadable is a fault, not silence.
    if ((error as { code?: string }).code === 'ENOENT') return undefined
    throw error
  }
}

/** The diagram of a case: written in the corpus, or the file it names beside it. */
async function diagramOfCase(one: CorpusCase): Promise<Record<string, unknown>> {
  if (one.diagram !== undefined) return one.diagram
  if (one.diagramFile === undefined) throw new Error(`${one.id}: has no diagram`)
  return JSON.parse(await readFile(resolve(dirname(CORPUS_PATH), one.diagramFile), 'utf8')) as Record<string, unknown>
}

/** The invariant findings of one diagram, as the gate reads them: every invariant, dismissed or not. */
async function invariantsOf(diagram: Record<string, unknown>, path: string): Promise<InvariantFinding[]> {
  const bytes = new TextEncoder().encode(JSON.stringify(diagram))
  const review = await reviewDiagram(diagram, nodeRegistry(), { path, bytes, revision: revisionOf(bytes) })
  return unique(review.blocking.map((finding) => ({ invariant: finding.ruleId, target: finding.targetId, outcome: finding.outcome ?? 'violated' })))
}

/** Every case with what the rules found in it, kept apart from what it was labelled with. */
export async function evaluateCorpus(): Promise<{ corpus: Corpus; actual: Map<string, InvariantFinding[]> }> {
  const corpus = await readCorpus()
  const actual = new Map<string, InvariantFinding[]>()
  for (const one of corpus.cases) actual.set(one.id, await invariantsOf(await diagramOfCase(one), one.id))
  return { corpus, actual }
}

type Tally = { tp: number; fp: number; fn: number }

function intersect(expected: readonly string[], actual: readonly string[]): number {
  const other = new Set(actual)
  return expected.filter((one) => other.has(one)).length
}

/** TP, FP and FN for one cut of the labels: a case contributes its targets, matched exactly. */
export function tallyOf(
  cases: ReadonlyArray<{ expect: InvariantFinding[]; actual: InvariantFinding[] }>,
  keep: (finding: InvariantFinding) => boolean,
  keyOf: (finding: InvariantFinding) => string = (finding) => `${finding.invariant}:${finding.target}:${finding.outcome}`,
): Tally {
  let tally = { tp: 0, fp: 0, fn: 0 }
  for (const one of cases) {
    // A case contributes each key once: two outcomes of one target are two rows of their own, but
    // one target in the row that matches on the target alone.
    const expected = [...new Set(one.expect.filter(keep).map(keyOf))]
    const actual = [...new Set(one.actual.filter(keep).map(keyOf))]
    tally = { tp: tally.tp + intersect(expected, actual), fp: tally.fp + actual.filter((key) => !expected.includes(key)).length, fn: tally.fn + expected.filter((key) => !actual.includes(key)).length }
  }
  return tally
}

export function rate(part: number, whole: number): string {
  return whole === 0 ? 'N/A' : (part / whole).toFixed(2)
}

function row(name: string, outcome: string, tally: Tally): string {
  return `| ${name} | ${outcome} | ${tally.tp} | ${tally.fp} | ${tally.fn} | ${rate(tally.tp, tally.tp + tally.fp)} | ${rate(tally.tp, tally.tp + tally.fn)} |`
}

/** The scores, per invariant: each outcome on its own, and the two together for whether anything was found. */
function scoresSection(cases: ReadonlyArray<{ expect: InvariantFinding[]; actual: InvariantFinding[] }>): string[] {
  const invariants = [...new Set(cases.flatMap((one) => [...one.expect, ...one.actual].map((finding) => finding.invariant)))].sort()
  const lines = ['| Invariant | Outcome | TP | FP | FN | Precision | Recall |', '| --- | --- | --- | --- | --- | --- | --- |']
  for (const invariant of invariants) {
    for (const outcome of OUTCOMES) {
      const ofIt = (finding: InvariantFinding) => finding.invariant === invariant && finding.outcome === outcome
      lines.push(row(invariant, outcome, tallyOf(cases, ofIt)))
    }
    lines.push(row(invariant, 'any', tallyOf(cases, (finding) => finding.invariant === invariant, (finding) => `${finding.invariant}:${finding.target}`)))
  }
  return lines
}

/**
 * The scores against labels made by someone who did not write the rules (#197). Until such a pass
 * exists, it says what is missing rather than passing the author's own labels off as independent.
 */
function independentSection(labels: IndependentLabels | undefined, cases: ReadonlyArray<{ id: string; expect: InvariantFinding[]; actual: InvariantFinding[] }>): string[] {
  const labelled = labels === undefined ? [] : cases.filter((one) => labels.expect[one.id] !== undefined)
  if (labels === undefined || labelled.length === 0) {
    return [
      '## Independent labels',
      '',
      'Not recorded yet. The labels above are the agent\'s own, written beside the rules: a regression pin, not independent validation. A reviewer who did not write the rules fills `src/testing/corpus/independent-labels.json` (an empty list for a case says nothing should be found) and names themselves in it; this section then reports their scores and every case where they differ.',
      '',
    ]
  }
  const lines = [
    '## Independent labels',
    '',
    `Labelled by ${labels.labelledBy}, on ${labelled.length} of ${cases.length} cases.${labels.note === undefined ? '' : ` ${labels.note}`}`,
    '',
    ...(labels.reviewer === 'human'
      ? []
      : ['This pass was made independently of the rules\' author, but it is not a person: it is an independent check, not the human validation #197 asks for.', '']),
    ...scoresSection(labelled.map((one) => ({ expect: labels.expect[one.id] ?? [], actual: one.actual }))),
    '',
    'Where the two label sets differ:',
    '',
  ]
  const differing = labelled.filter((one) => one.expect.map(said).sort().join('|') !== (labels.expect[one.id] ?? []).map(said).sort().join('|'))
  if (differing.length === 0) lines.push('No case differs.')
  for (const one of differing) {
    lines.push(`- **${one.id}**: the author says ${one.expect.map(said).sort().join(', ') || 'none'}; the independent pass says ${(labels.expect[one.id] ?? []).map(said).sort().join(', ') || 'none'}.`)
  }
  lines.push('')
  return lines
}

function casesSection(cases: ReadonlyArray<{ id: string; source: string; rationale: string; expect: InvariantFinding[]; actual: InvariantFinding[] }>): string[] {
  const lines = ['| Case | Source | Expected | Found | |', '| --- | --- | --- | --- | --- |']
  for (const one of cases) {
    const expected = one.expect.map(said).sort()
    const actual = one.actual.map(said).sort()
    const same = expected.join('|') === actual.join('|')
    lines.push(`| ${one.id} | ${one.source} | ${expected.join('<br>') || 'none'} | ${actual.join('<br>') || 'none'} | ${same ? 'match' : 'differs'} |`)
  }
  lines.push('', 'Each case and why it is labelled as it is:', '')
  for (const one of cases) lines.push(`- **${one.id}** (${one.source}): ${one.rationale}`)
  return lines
}

/** What each drawing of the evaluation and the trap now asks, and what the gate makes of it. */
async function drawingsSection(): Promise<string[]> {
  const root = fileURLToPath(ROOT_URL)
  const files = [...(await readdir(join(root, 'examples')))].filter((name) => name.endsWith('.json')).sort().map((name) => `examples/${name}`)
  files.push('src/testing/trap.json')
  const registry = nodeRegistry()
  const lines = ['| Drawing | Questions | Invariants | Gate |', '| --- | --- | --- | --- |']
  let blocking = 0
  for (const path of files) {
    const text = await readFile(join(root, path), 'utf8')
    const parsed = JSON.parse(text) as Record<string, unknown>
    const name = basename(path, '.json')
    if (!Array.isArray(parsed.nodes)) {
      const held = Array.isArray(parsed.diagrams) ? parsed.diagrams.length : 0
      lines.push(`| ${name} | — | — | 2 (a save of ${held} diagrams is refused) |`)
      continue
    }
    const bytes = new TextEncoder().encode(text)
    const review = await reviewDiagram(parsed, registry, { path, bytes, revision: revisionOf(bytes) })
    const invariants = review.blocking.map((finding) => `${finding.ruleId}@${finding.targetId} (${finding.outcome ?? 'violated'})`)
    if (invariants.length > 0) blocking++
    lines.push(`| ${name} | ${review.questions.length} | ${invariants.join('<br>') || 'none'} | ${invariants.length > 0 ? 1 : 0} |`)
  }
  lines.push('', `${blocking} of these drawings block the gate.`)
  return lines
}

/** The whole report, as the markdown file under docs/evaluation. */
export async function invariantReport(): Promise<string> {
  const { corpus, actual } = await evaluateCorpus()
  const independent = await readIndependent()
  const cases = corpus.cases.map((one) => ({ ...one, actual: actual.get(one.id) ?? [] }))
  const lines = [
    '# Invariants: the labelled corpus',
    '',
    'Generated by `npm run report:invariants` from `src/testing/corpus/invariants.json` and the independent labels in `src/testing/corpus/independent-labels.json`. Do not edit it by hand.',
    '',
    `Labelled by ${corpus.labelledBy}. ${corpus.reviewNote}`,
    '',
    'A case contributes each invariant target once. TP is a target found with the labelled outcome, FP is one found that was not labelled, and FN is one labelled that was not found. An outcome mismatch counts as a false positive for the outcome found and a false negative for the one expected. Precision is TP/(TP+FP), recall is TP/(TP+FN), and N/A means the denominator is zero. The "any" row matches on target alone, to say whether anything was found there whatever its outcome.',
    '',
    'Gate is the exit code the gate gives for a drawing: 1 when an invariant is found, 0 when none is, and 2 when the file is refused.',
    '',
    '## Scores',
    '',
    ...scoresSection(cases),
    '',
    ...independentSection(independent, cases),
    '## Cases',
    '',
    ...casesSection(cases),
    '',
    '## The twenty drawings and the trap',
    '',
    ...(await drawingsSection()),
    '',
  ]
  return lines.join('\n')
}
