import type { Model } from '../model/types.ts'
import type { Registry } from '../packs/registry.ts'
import { packsFor } from '../packs/registry.ts'
import type { PackManifest } from '../packs/types.ts'
import { unansweredFindings } from './answered.ts'
import { runRules } from './engine.ts'
import type { Finding } from './types.ts'

/** What the review shows for one model: the packs it runs with and the findings still worth asking. */
export type ShownReview = { model: Model; packs: PackManifest[]; findings: Finding[] }

/**
 * What the review shows for a model: its packs worked out, its rules run, and the dismissed and
 * answered questions hidden. The store and a headless run both call this, so they show one review.
 */
export function shownReview(model: Model, registry: Registry): ShownReview {
  const packs = packsFor(model, registry)
  return { model, packs, findings: unansweredFindings(model, runRules(model, packs)) }
}
