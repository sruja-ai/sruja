import { drawingProblems } from '../../src/io/drawingLimits.ts'
import { resolveFlowDiagrams } from '../../src/model/flowsRead.ts'
import type { ResourceMatchIssues } from '../../src/model/resourceMatches.ts'
import type { Model } from '../../src/model/types.ts'
import { parseModel } from '../../src/model/validate.ts'
import type { ParseOptions } from '../../src/model/validate.ts'
import { describeLeftOut, packRefsOf, packsFor } from '../../src/packs/registry.ts'
import type { Registry } from '../../src/packs/registry.ts'
import type { PackManifest } from '../../src/packs/types.ts'
import { unansweredFindings } from '../../src/rules/answered.ts'
import { mergeFindings, runRules } from '../../src/rules/engine.ts'
import type { Question } from '../../src/rules/engine.ts'
import { decisionCheckOf, type UnresolvedCheck } from '../../src/rules/decisionCheck.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Finding } from '../../src/rules/types.ts'
import { diagramsOf } from './diagramFile.ts'
import type { DiagramInput } from './diagramFile.ts'
import { shapeProblems } from './limits.ts'
import { InputError, textOf } from './readInput.ts'
import type { SourceFile } from './readInput.ts'

/** What one review of one file came to: the drawing, the packs it ran with, and what they ask. */
export type Review = {
  file: SourceFile
  name?: string
  /** Set only when the file holds several diagrams, to tell them apart by saved ID. */
  diagramId?: string
  model: Model
  packs: PackManifest[]
  /** The questions a person sees, with the dismissed ones left out. */
  findings: Finding[]
  questions: Question[]
  /** The findings the gate blocks on: decidable invariants, dismissed or not. */
  blocking: Finding[]
  /** The bound decisions that could not be checked: a reference the drawing cannot settle, a connection it could not read, nothing to check, or a record that does not read. The gate blocks on each. */
  unresolved: UnresolvedCheck[]
  /** How much the bound decisions were checked: said only when the drawing carries a binding, so an allowed access is told from no binding at all. */
  decisionChecks?: { records: number; checked: number; allowed: number; violated: number }
}

/**
 * Reads and reviews one diagram file with the packs it lists. Throws InputError when the file is
 * not a diagram, lists a pack that is not available, or does not hold together.
 */
export async function reviewSource(file: SourceFile, registry: Registry): Promise<Review> {
  const { diagram, name } = diagramInputs(file)[0]!
  return await reviewDiagram(diagram, registry, file, name)
}

function parseSourceJson(file: SourceFile): unknown {
  try {
    return JSON.parse(textOf(file))
  } catch (error) {
    if (error instanceof InputError) throw error
    throw new InputError(`${file.path}: is not JSON`, 'json')
  }
}

function diagramInputs(file: SourceFile, allowMany = false): DiagramInput[] {
  const inputs = diagramsOf(parseSourceJson(file), file.path, allowMany)
  for (const input of inputs) {
    const shape = shapeProblems(input.diagram)
    if (shape.length > 0) throw new InputError(shape.map((problem) => `${file.path}: ${problem}`))
  }
  return inputs
}

/**
 * Reads and reviews every diagram in a file, enforcing whole-file limits and validating
 * cross-diagram flow references when the file holds several diagrams. Throws InputError when
 * any diagram or the bundle envelope fails validation.
 */
export async function reviewsOfSource(file: SourceFile, registry: Registry, command: string): Promise<Review[]> {
  const parsed = parseSourceJson(file)
  const problems = drawingProblems(parsed, command)
  if (problems.length > 0) throw new InputError(problems.map((problem) => `${file.path}: ${problem}`))
  const inputs = diagramsOf(parsed, file.path, true)
  if (inputs.length === 1) {
    const { diagram, name } = inputs[0]!
    const shape = shapeProblems(diagram)
    if (shape.length > 0) throw new InputError(shape.map((problem) => `${file.path}: ${problem}`))
    return [await reviewDiagram(diagram, registry, file, name)]
  }

  // Parse every diagram first so cross-diagram flow steps can be checked against the whole file.
  const ids = new Set<string>()
  const read: { input: DiagramInput; id: string; label: string; model: Model; packs: PackManifest[] }[] = []
  for (const [index, input] of inputs.entries()) {
    const id = input.id!
    if (ids.has(id)) throw new InputError(`${file.path}: diagram ${index + 1}: duplicate id ${JSON.stringify(id)}`)
    ids.add(id)
    const label = `${file.path}#${id} (${input.name!})`
    const { model, packs } = await readDiagramModel(input.diagram, registry, label, false, () => 'defer')
    read.push({ input, id, label, model, packs })
  }
  const byId = new Map(read.map((entry) => [entry.id, entry.model]))
  return read.map((entry) => {
    const stepWarnings: string[] = []
    const model = resolveFlowDiagrams(entry.model, (id) => byId.get(id), stepWarnings)
    if (stepWarnings.length > 0) throw new InputError(stepWarnings.map((warning) => `${entry.label}: ${warning}`))
    return reviewOfModel(model, entry.packs, file, entry.input.name, entry.id)
  })
}

export async function reviewsForDiff(file: SourceFile, registry: Registry): Promise<Review[]> {
  const reviews: Review[] = []
  for (const { diagram, name, id } of diagramInputs(file, true)) {
    // The saved id goes with the review, so a check of a file of several diagrams names its own.
    reviews.push(await reviewDiagram(diagram, registry, file, name, id))
  }
  return reviews
}

type ReadDiagramModel = Pick<Review, 'model' | 'packs'> & { resourceMatchIssues?: ResourceMatchIssues }

/** Reads a diagram for resource comparison, including confirmation issues the report can show. */
export async function readDiagramSource(file: SourceFile, registry: Registry): Promise<ReadDiagramModel> {
  const { diagram } = diagramInputs(file)[0]!
  return await readDiagramModel(diagram, registry, file.path, true)
}

/**
 * Reviews one diagram already read: the packs it lists, and one made from the block types it
 * defines, exactly as the browser runs them. Throws InputError when a pack is not available or
 * the diagram does not hold together. `file` is what the errors and the review are labelled with;
 * its bytes are not read again.
 */
export async function reviewDiagram(diagram: Record<string, unknown>, registry: Registry, file: SourceFile, name?: string, diagramId?: string): Promise<Review> {
  const { model, packs } = await readDiagramModel(diagram, registry, file.path)
  return reviewOfModel(model, packs, file, name, diagramId)
}

function reviewOfModel(model: Model, packs: PackManifest[], file: SourceFile, name?: string, diagramId?: string): Review {
  // The gate reads every finding, since putting a question aside in the app cannot suppress a
  // decidable violation; the review a person reads leaves the dismissed ones out.
  const everyFinding = runRules(model, packs, { includeDismissed: true })
  const dismissed = new Set(model.dismissed)
  // A question answered with a comment is hidden too, as the app hides it; neither answer nor dismissal
  // keeps a violation out of the gate, which reads every finding.
  const findings = unansweredFindings(model, everyFinding.filter((finding) => !dismissed.has(findingKey(finding))))
  const check = decisionCheckOf(model, diagramId ?? '', packs)

  return {
    file,
    ...(name === undefined ? {} : { name }),
    ...(diagramId === undefined ? {} : { diagramId }),
    model,
    packs,
    findings,
    questions: mergeFindings(findings),
    blocking: everyFinding.filter((finding) => finding.kind === 'invariant'),
    unresolved: check.unresolved,
    ...(check.records === 0 && check.unresolved.length === 0 ? {} : { decisionChecks: { records: check.records, checked: check.checked, allowed: check.allowed, violated: check.violated } }),
  }
}

async function readDiagramModel(
  diagram: Record<string, unknown>,
  registry: Registry,
  path: string,
  reportResourceIssues = false,
  around?: ParseOptions['around'],
): Promise<ReadDiagramModel> {
  // The registry finds its packs the first time it is asked: a headless run must wait for that like the browser does.
  await registry.whenLoaded()
  const active = registry.activeFor(packRefsOf(diagram))
  if (active.leftOut.length > 0) throw new InputError(active.leftOut.map((leftOut) => `${path}: ${describeLeftOut(leftOut)}`))

  const result = await parseModel(diagram, active.packs, around === undefined ? undefined : { around })
  if (!result.ok) throw new InputError(result.errors.map((problem) => `${path}: ${problem}`))
  // The shared parser loads what holds together and says what it left out, as the browser must: a
  // person can still see and fix the rest. A headless review must not: a connection it dropped, a
  // group it moved, a rule it never read would make the gate pass on something the file does not say.
  const issues = reportResourceIssues ? result.resourceMatchIssues : undefined
  // Who is responsible and the policy records are another matter: no question depends on them, so an entry that does not read must not change an exit code.
  const harmless = new Set([...(issues?.warnings ?? []), ...(result.responsibilityWarnings ?? []), ...(result.policyRecordWarnings ?? [])])
  const refused = result.warnings.filter((warning) => !harmless.has(warning))
  if (refused.length > 0) throw new InputError(refused.map((warning) => `${path}: ${warning}`))

  // The same packs the browser runs: the installed ones, plus one made from the block types the
  // drawing defines, so a block that extends a core kind is read as that kind by the rules.
  return { model: result.model, packs: packsFor(result.model, registry), resourceMatchIssues: issues }
}
