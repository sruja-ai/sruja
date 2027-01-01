import { edgeFactState, nodeFactState } from '../canvas/factState.ts'
import { isConfirmed } from '../model/evidence.ts'
import { stepsOf } from '../model/flows.ts'
import { maturityEvidence } from '../model/maturityEvidence.ts'
import { isNote } from '../model/notes.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'

export const milestones = [
  { stage: 'Reviewed', prompt: 'Cite the reviewer, date and outcome of the design review.' },
  { stage: 'Validated', prompt: 'Cite a passing test or code check, revision and result.' },
  { stage: 'Operationally verified', prompt: 'Cite a dated runtime observation, environment and outcome.' },
]

export function dimensions(model: Model, packs: readonly PackManifest[]) {
  const blocks = model.nodes.filter(node => !isNote(node))
  const names = new Map(blocks.map(node => [node.id, node.name]))
  const links = model.edges.filter(edge => names.has(edge.from) && names.has(edge.to))
  function inventory(items: (ModelNode | ModelEdge)[]) {
    const counts = maturityEvidence(items)
    const details = items.map(item => {
      const edge = 'from' in item
      const label = edge ? [names.get(item.from), names.get(item.to)].join(' → ') : item.name
      const fact = edge ? edgeFactState(item) : nodeFactState(item, packs)
      const sources = Object.entries(item.evidence ?? {}).map(([key, entry]) =>
        [key || 'Item', entry.origin, entry.tool, isConfirmed(entry) && 'confirmed'].filter(Boolean).join(' · '))
      const unknown = [...new Set(fact.unknownKeys.map(key => key || 'item'))]
      const assumptions = fact.assumedKeys.map(key => key || 'item')
      return {
        label, unknown: fact.unknown,
        detail: [
          ...sources,
          assumptions.length && 'Needs confirmation — ' + assumptions.join(', '),
          unknown.length && 'Unknown — ' + unknown.join(', '),
        ].filter(Boolean).join(' / ') || 'No recorded evidence',
      }
    })
    const unknown = details.filter(row => row.unknown).length
    return {
      details,
      summary: [counts.total + ' items', counts.assumed && counts.assumed + ' with assumptions', unknown && unknown + ' with unknowns',
        counts.missing && counts.missing + ' without item evidence', counts.total && counts.confirmed + ' confirmed at item level'].filter(Boolean).join(' · '),
    }
  }
  const flows = (model.flows ?? []).map(flow => ({ label: flow.name, steps: stepsOf(model, flow).length }))
  const active = flows.filter(flow => flow.steps > 0)
  return [
    {
      name: 'Components', designed: blocks.length > 0, ...inventory(blocks),
      design: 'Draw a block and describe its responsibility.',
      review: 'Check component responsibilities and boundaries with the owners.',
    },
    {
      name: 'Connections', designed: links.length > 0, ...inventory(links),
      design: 'Connect two components and describe what crosses the boundary.',
      review: 'Check direction, dependencies and recovery behavior with the owners.',
    },
    {
      name: 'Scenarios', designed: active.length > 0,
      summary: active.length + ' scenarios with steps' + (flows.length > active.length ? ' · ' + (flows.length - active.length) + ' empty' : ''),
      details: flows.map(flow => ({ label: flow.label, detail: flow.steps + ' steps' })),
      design: 'Record the steps of a critical user journey in a flow.',
      review: 'Walk through a typical journey and an outage scenario with the owners.',
    },
  ]
}

export type Dimension = ReturnType<typeof dimensions>[number]

/** The drawing establishes only the presence of a design. Later stages are user attestations. */
export function assess(dimension: Dimension, records: readonly string[]) {
  if (!dimension.designed) return { stage: 'Concept', next: dimension.design, count: 0 }
  let count = 0
  while (count < milestones.length && records[count]?.trim()) count++
  const stage = count ? milestones[count - 1]!.stage + ' (self-reported)' : 'Designed'
  const next = count === 0 ? dimension.review + ' ' + milestones[0]!.prompt
    : milestones[count]?.prompt ?? 'Recheck the evidence when the design or environment changes.'
  return { stage, next, count }
}
