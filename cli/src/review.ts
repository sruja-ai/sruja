import type { Model } from '../../src/model/types.ts'
import { parseModel } from '../../src/model/validate.ts'
import { describeLeftOut, packRefsOf, packsFor } from '../../src/packs/registry.ts'
import type { Registry } from '../../src/packs/registry.ts'
import type { PackManifest } from '../../src/packs/types.ts'
import { unansweredFindings } from '../../src/rules/answered.ts'
import { mergeFindings, runRules } from '../../src/rules/engine.ts'
import type { Question } from '../../src/rules/engine.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Finding } from '../../src/rules/types.ts'
import { diagramOf } from './diagramFile.ts'
import { shapeProblems } from './limits.ts'
import { InputError, textOf } from './readInput.ts'
import type { SourceFile } from './readInput.ts'

/** What one review of one file came to: the drawing, the packs it ran with, and what they ask. */
export type Review = {
  file: SourceFile
  name?: string
  model: Model
  packs: PackManifest[]
  /** The questions a person sees, with the dismissed ones left out. */
  findings: Finding[]
  questions: Question[]
  /** The findings the gate blocks on: decidable invariants, dismissed or not. */
  blocking: Finding[]
}

/**
 * Reads and reviews one diagram file with the packs it lists. Throws InputError when the file is
 * not a diagram, lists a pack that is not available, or does not hold together.
 */
export async function reviewSource(file: SourceFile, registry: Registry): Promise<Review> {
  let parsed: unknown
  try {
    parsed = JSON.parse(textOf(file))
  } catch (error) {
    if (error instanceof InputError) throw error
    throw new InputError(`${file.path}: is not JSON`)
  }
  const { diagram, name } = diagramOf(parsed, file.path)
  const shape = shapeProblems(diagram)
  if (shape.length > 0) throw new InputError(shape.map((problem) => `${file.path}: ${problem}`).join('\n'))
  return await reviewDiagram(diagram, registry, file, name)
}

/**
 * Reviews one diagram already read: the packs it lists, and one made from the block types it
 * defines, exactly as the browser runs them. Throws InputError when a pack is not available or
 * the diagram does not hold together. `file` is what the errors and the review are labelled with;
 * its bytes are not read again.
 */
export async function reviewDiagram(diagram: Record<string, unknown>, registry: Registry, file: SourceFile, name?: string): Promise<Review> {
  // The registry finds its packs the first time it is asked: a headless run must wait for that like the browser does.
  await registry.whenLoaded()
  const active = registry.activeFor(packRefsOf(diagram))
  if (active.leftOut.length > 0) throw new InputError(active.leftOut.map((leftOut) => `${file.path}: ${describeLeftOut(leftOut)}`).join('\n'))

  const result = await parseModel(diagram, active.packs)
  if (!result.ok) throw new InputError(result.errors.map((problem) => `${file.path}: ${problem}`).join('\n'))
  // The shared parser loads what holds together and says what it left out, as the browser must: a
  // person can still see and fix the rest. A headless review must not: a connection it dropped, a
  // group it moved, a rule it never read would make the gate pass on something the file does not say.
  if (result.warnings.length > 0) throw new InputError(result.warnings.map((warning) => `${file.path}: ${warning}`).join('\n'))

  // The same packs the browser runs: the installed ones, plus one made from the block types the
  // drawing defines, so a block that extends a core kind is read as that kind by the rules.
  const packs = packsFor(result.model, registry)
  // The gate reads every finding, since putting a question aside in the app cannot suppress a
  // decidable violation; the review a person reads leaves the dismissed ones out.
  const everyFinding = runRules(result.model, packs, { includeDismissed: true })
  const dismissed = new Set(result.model.dismissed)
  // A question answered with a comment is hidden too, as the app hides it; neither answer nor dismissal
  // keeps a violation out of the gate, which reads every finding.
  const findings = unansweredFindings(result.model, everyFinding.filter((finding) => !dismissed.has(findingKey(finding))))

  return {
    file,
    ...(name === undefined ? {} : { name }),
    model: result.model,
    packs,
    findings,
    questions: mergeFindings(findings),
    blocking: everyFinding.filter((finding) => finding.kind === 'invariant'),
  }
}
