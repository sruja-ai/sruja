import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { compareDesigns } from './compare.ts'
import { laterTargetOf } from './lostRetryEvidence.ts'
import { worse } from './proposedChange.ts'

/** What a change between two snapshots does to the findings, each listed rather than counted. `settled` is what it settles, `added` what the later snapshot is asked and the earlier was not, `worsened` what both are asked, more seriously of the later one. */
export type FindingChanges = { settled: Finding[]; added: Finding[]; worsened: Finding[] }

/**
 * The findings a change from `base` to `next` settles, adds and makes worse, over every kind of finding: an advisory
 * question is listed beside a proven invariant. `settled` is what the comparison of the two drawings settles; `added`
 * and `worsened` read what the packs ask of each, dismissed questions included, matching a finding by its pack, rule,
 * target and property.
 */
export function findingChanges(base: Model, next: Model, packs: readonly PackManifest[]): FindingChanges {
  const match = laterTargetOf(base, next)
  const key = (f: Finding, target: string | null) => JSON.stringify([f.packId, f.ruleId, target, f.propertyKey])
  const asked = (m: Model) => runRules(m, packs, { includeDismissed: true })
  const previous = new Map<string, Finding[]>()
  for (const f of asked(base)) {
    const id = key(f, match(f))
    const bucket = previous.get(id) ?? []
    bucket.push(f)
    previous.set(id, bucket)
  }
  const added: Finding[] = []
  const worsened: Finding[] = []
  for (const f of asked(next)) {
    const old = previous.get(key(f, f.targetId))
    if (!old?.length) added.push(f)
    else {
      // Each previous finding can account for only one current finding.
      const same = old.findIndex(before => !worse(before, f) && !worse(f, before))
      const at = same >= 0 ? same : old.findIndex(before => !worse(before, f))
      if (at < 0) worsened.push(f)
      old.splice(Math.max(0, at), 1)
    }
  }
  return { settled: compareDesigns(base, next, packs, packs).settled.flatMap(question => question.findings), added, worsened }
}
