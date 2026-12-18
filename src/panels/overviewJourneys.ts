import { flowsOf, stepsOf } from '../model/flows.ts'
import { overviewOf } from '../model/overview.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { ContextParticipant, ContextRelation } from './systemOverview.ts'

/*
 * The journeys of the system, as the overview tells them: the scenarios the diagrams record, with
 * their start, their outcome and how many beats they take, and — for a system that records none —
 * a few paths traced from the drawn connections, said out loud to be inferred. A traced path is a
 * reading of what is drawn, never a saved scenario and never a run.
 */

/** One journey as the overview tells it: the flow by name, and the diagram that records it. */
export type OverviewJourney = { diagramId: string; flowId: string; name: string; diagramName: string }

/** What the system says of itself, and what is read when it says nothing. */
export type OverviewWords = {
  /** The purpose in the maintainer's own words, or null when none is written: it stays unknown. */
  purpose: string | null
  /** The journeys that stand for the outcomes, in the order they are told. */
  journeys: OverviewJourney[]
  /** Whether that order is the maintainer's own choice. False: recorded order, and the view says so. */
  chosen: boolean
}

/**
 * The overview words of the system: what its top diagram carries, with every journey it names
 * resolved against the diagrams as they are now. A reference to a diagram or flow that is gone
 * drops out — it never opens a different journey in its place. When nothing was chosen, the
 * recorded scenarios come in drawing and author order under a neutral flag.
 */
export function overviewWordsOf(members: readonly StoredDiagram[]): OverviewWords {
  const root = members[0]
  const meta = root ? overviewOf(root.model) : undefined
  const chosen = meta?.journeys ?? []
  if (chosen.length > 0) {
    const journeys: OverviewJourney[] = []
    for (const ref of chosen) {
      const diagram = members.find((one) => one.id === ref.diagram)
      const flow = diagram ? flowsOf(diagram.model).find((own) => own.id === ref.flow) : undefined
      if (!diagram || !flow) continue
      journeys.push({ diagramId: diagram.id, flowId: flow.id, name: flow.name, diagramName: diagram.name })
    }
    if (journeys.length > 0) return { purpose: meta?.purpose ?? null, journeys, chosen: true }
  }
  const journeys = members.flatMap((diagram) => flowsOf(diagram.model).map((flow) => ({ diagramId: diagram.id, flowId: flow.id, name: flow.name, diagramName: diagram.name })))
  return { purpose: meta?.purpose ?? null, journeys, chosen: false }
}

/** Every recorded journey of the system, for the chooser: the flows of each diagram, in drawing and author order. */
export function recordedJourneysOf(members: readonly StoredDiagram[]): OverviewJourney[] {
  return members.flatMap((diagram) => flowsOf(diagram.model).map((flow) => ({ diagramId: diagram.id, flowId: flow.id, name: flow.name, diagramName: diagram.name })))
}

/** A recorded journey as the overview sums it up: where it starts, where it lands, how long it runs. */
export type JourneySummary = OverviewJourney & {
  /** How many beats the journey takes, its variants resolved in. */
  steps: number
  /** How many variants are recorded of it, beside the main telling. */
  variants: number
  /** The first beat in words, or null when the recording starts without one. */
  start: string | null
  /** The conclusion in words, or null when the recording has none to end on. */
  outcome: string | null
}

/** The journeys to tell, each with the counts and the words of its telling. */
export function journeySummariesOf(members: readonly StoredDiagram[], words: OverviewWords): JourneySummary[] {
  return words.journeys.flatMap((journey) => {
    const diagram = members.find((one) => one.id === journey.diagramId)
    const flow = diagram ? flowsOf(diagram.model).find((own) => own.id === journey.flowId) : undefined
    if (!diagram || !flow) return []
    const told = stepsOf(diagram.model, flow)
    const first = told[0]?.caption?.trim() ?? null
    const last = told.findLast((step) => step.type === 'conclusion')?.caption?.trim() ?? null
    const variants = flowsOf(diagram.model).filter((own) => own.base === flow.id).length
    return [{ ...journey, steps: told.length, variants, start: first === '' ? null : first, outcome: last === '' ? null : last }]
  })
}

/** One hop of a traced path: two participants, the words on the join, and where it is drawn. */
export type JourneyHop = {
  from: string
  to: string
  /** The words the drawing gives the join, or null when it says none. */
  label: string | null
  /** The diagram the join is drawn in, and the block the hop lands on, for opening it. */
  diagramId: string
  toBlockId: string | null
}

/** A path traced from the drawn connections: said to be inferred, never saved as a scenario. */
export type DerivedPath = { id: string; hops: JourneyHop[] }

const MAX_HOPS = 3

/**
 * A few paths traced from the participants and their joins: one per distinct way a person reaches
 * anything else, two beats at most past the first, and none that repeats another's tail — every
 * path stops where everything funnels into the system itself. Only for a system that records no
 * journey of its own; a system that records one is told in its own words instead.
 */
export function derivedPathsOf(participants: readonly ContextParticipant[], relations: readonly ContextRelation[]): DerivedPath[] {
  const of = new Map(participants.map((one) => [one.id, one]))
  const outOf = new Map<string, ContextRelation[]>()
  for (const relation of relations) {
    outOf.set(relation.from, [...(outOf.get(relation.from) ?? []), relation])
  }
  const systemIds = new Set(participants.filter((one) => one.role === 'system').map((one) => one.id))

  const hopOf = (relation: ContextRelation): JourneyHop => {
    const target = of.get(relation.to)
    return {
      from: of.get(relation.from)?.name ?? relation.from,
      to: target?.name ?? relation.to,
      label: relation.label.trim() === '' ? null : relation.label,
      diagramId: target?.target?.diagramId ?? '',
      toBlockId: target?.target?.blockId ?? null,
    }
  }
  const walk = (first: ContextRelation): JourneyHop[] => {
    const hops = [hopOf(first)]
    let at = first.to
    const seen = new Set<string>([first.from])
    for (let depth = 1; depth < MAX_HOPS; depth++) {
      if (systemIds.has(at)) break
      seen.add(at)
      const onward = (outOf.get(at) ?? []).find((next) => !seen.has(next.to) && !systemIds.has(next.from))
      if (onward === undefined) break
      hops.push(hopOf(onward))
      at = onward.to
    }
    return hops
  }

  const paths: DerivedPath[] = []
  const begun = new Set<string>()
  for (const one of participants) {
    if (one.role !== 'person') continue
    for (const relation of outOf.get(one.id) ?? []) {
      // One path per distinct way out: the same first hop is not told twice for its second.
      const key = `${relation.from}\n${relation.to}`
      if (begun.has(key)) continue
      begun.add(key)
      paths.push({ id: key, hops: walk(relation) })
    }
  }
  return paths
}

/** Whether any diagram of the system records a journey. */
export function recordsJourneysOf(members: readonly StoredDiagram[]): boolean {
  return members.some((diagram) => flowsOf(diagram.model).length > 0)
}
