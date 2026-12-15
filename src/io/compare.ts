import type { PackManifest } from '../packs/types.ts'
import type { Model } from '../model/types.ts'
import { packRegistry, packsOfModel } from '../packs/registry.ts'
import type { Registry } from '../packs/registry.ts'
import { askedKey, mergeFindings, runRules } from '../rules/engine.ts'
import type { Asked } from '../rules/engine.ts'

/**
 * The case for a change, said by the review itself (story 7): the questions the proposed design
 * settles, the ones both designs are asked, and the ones the change adds. Two drawings, one review,
 * side by side.
 *
 * Questions are matched by their key — the rule that asks, how seriously, and in what words — so a
 * question that reads the same in both designs counts as asked by both, whatever its target. The
 * two drawings need not share how their blocks were numbered: each question is named from the
 * design the review asked it of, so an id that both drawings gave to different blocks is no
 * confusion.
 */

/** What a question is about, in the names of the drawing: one name, or several, or the two ends of a connection. */
export function aboutOf(model: Model, asked: Asked): string {
  const said = asked.findings.map((finding) => {
    const block = model.nodes.find((node) => node.id === finding.targetId)
    if (block) return block.name
    const connection = model.edges.find((edge) => edge.id === finding.targetId)
    if (connection) {
      const from = model.nodes.find((node) => node.id === connection.from)?.name ?? connection.from
      const to = model.nodes.find((node) => node.id === connection.to)?.name ?? connection.to
      return `${from} → ${to}`
    }
    return finding.targetId
  })
  return said.join(', ')
}

export type DesignComparison = {
  /** Questions this design is asked and the other is not: what the change settles. */
  settled: Asked[]
  /** Questions both designs are asked. */
  kept: Asked[]
  /** Questions the other design is asked and this one is not: what the change takes on. */
  added: Asked[]
}

/** What the other design runs: its packs, read after the packs of the build have been. The packs ship with the app and are read the first time something asks for one — asking here, so a design is read as it lists its packs however the drawing on screen was opened. */
export async function otherPacksOf(model: Model, registry: Registry = packRegistry): Promise<readonly PackManifest[]> {
  await registry.whenLoaded()
  return packsOfModel(model, registry)
}

export function compareDesigns(mine: Model, other: Model, minePacks: readonly PackManifest[], otherPacks: readonly PackManifest[]): DesignComparison {
  const keysOf = (list: readonly Asked[]) => new Set(list.map(askedKey))
  // Each design is asked what its own packs make of it, as it would be asked with the drawing open: a block of a
  // pack this design does not read is a kind of nothing, and a review run without the pack asks nothing of it.
  const mineAsked = mergeFindings(runRules(mine, minePacks))
  const otherAsked = mergeFindings(runRules(other, otherPacks))
  const otherKeys = keysOf(otherAsked)
  const mineKeys = keysOf(mineAsked)
  return {
    settled: mineAsked.filter((question) => !otherKeys.has(askedKey(question))),
    kept: mineAsked.filter((question) => otherKeys.has(askedKey(question))),
    added: otherAsked.filter((question) => !mineKeys.has(askedKey(question))),
  }
}
