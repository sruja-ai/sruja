import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { compareDesigns } from './compare.ts'
import { laterTargetOf } from './lostRetryEvidence.ts'
import { matchKeyOf, matchedFindings } from './proposedChange.ts'

/** The findings a change between two snapshots settles, adds and makes worse, each listed rather than counted. */
export type FindingChanges = { settled: Finding[]; added: Finding[]; worsened: Finding[] }

/**
 * The findings a change from `base` to `next` settles, adds and makes worse, over every kind of finding: an advisory
 * question is listed beside a proven invariant. `settled` is what the comparison of the two drawings settles; `added`
 * and `worsened` read what the packs ask of each, dismissed questions included, matching a finding by its pack, rule,
 * target and property, so a question asked less seriously than before is in neither: a proven invariant that the
 * change leaves only asked gently is settled, not added or worsened.
 */
export function findingChanges(base: Model, next: Model, packs: readonly PackManifest[]): FindingChanges {
  const asked = (m: Model) => runRules(m, packs, { includeDismissed: true })
  const { added, worsened } = matchedFindings(asked(base), asked(next), matchKeyOf, laterTargetOf(base, next))
  return { settled: compareDesigns(base, next, packs, packs).settled.flatMap(question => question.findings), added, worsened }
}
