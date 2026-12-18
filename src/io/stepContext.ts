import { aboutLinks, aboutValueOf, resolveAbout } from '../model/about.ts'
import { decisionsAbout } from '../model/decisions.ts'
import type { Model, Step } from '../model/types.ts'

/*
 * What a newcomer reads beside a step of a scenario (roadmap #176): who owns the blocks the step
 * lights, where their docs are, what was decided about them, and which of them are out of action in
 * this step. Read from the drawing each time — never a second onboarding document, and nothing
 * invented from connectivity alone.
 */

/** The lines to read beside a step: owners, docs, decisions, and the blocks out of action. */
export function stepContextOf(modelLike: Model, step: Step): string[] {
  const out: string[] = []
  const lit = new Set<string>([...(step.nodes ?? [])])
  if (step.edge !== undefined) {
    const connection = modelLike.edges.find((edge) => edge.id === step.edge)
    if (connection) {
      lit.add(connection.from)
      lit.add(connection.to)
    }
  }

  const owners = new Set<string>()
  for (const id of lit) {
    const owner = aboutValueOf(resolveAbout(modelLike.nodes, modelLike.about, id), 'owner')
    if (owner !== undefined) owners.add(owner)
  }
  if (owners.size > 0) out.push(`Owned by ${[...owners].join(', ')}`)

  for (const id of lit) {
    const block = modelLike.nodes.find((one) => one.id === id)
    if (!block) continue
    const docs = aboutLinks(block.about).find((link) => link.key === 'docs')
    if (docs !== undefined) out.push(`Docs for ${block.name}: ${docs.href}`)
  }

  for (const id of lit) {
    for (const decision of decisionsAbout(modelLike, id)) {
      out.push(`Decided about ${modelLike.nodes.find((one) => one.id === id)?.name ?? id}: ${decision.statement}`)
    }
  }

  if ((step.failedNodes ?? []).length > 0) {
    const names = (step.failedNodes ?? []).map((id) => modelLike.nodes.find((one) => one.id === id)?.name ?? id)
    out.push(`Out of action in this step: ${names.join(', ')}`)
  }
  return out
}
