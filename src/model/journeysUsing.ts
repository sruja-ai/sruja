import { flowsOf, stepsOf } from './flows.ts'
import type { Model, Step } from './types.ts'

/** A recorded scenario a block takes part in, and what it says at each step that lights the block. */
export type JourneyUsing = { flowId: string; name: string; steps: { number: number; caption: string }[] }

/** Returns the scenarios of this diagram with a step that lights the block or runs along one of its connections. */
export function journeysUsing(model: Pick<Model, 'flows' | 'edges'>, blockId: string): JourneyUsing[] {
  const connections = new Set(model.edges.filter((edge) => edge.from === blockId || edge.to === blockId).map((edge) => edge.id))
  // Ids of blocks and connections are only unique within a diagram, so a step in another diagram is not this block's.
  const uses = (step: Step): boolean =>
    (step.diagram === undefined && ((step.edge !== undefined && connections.has(step.edge)) || step.nodes?.includes(blockId) === true)) || (step.parallel ?? []).some(uses)
  return flowsOf(model).flatMap((flow) => {
    const steps = stepsOf(model, flow).flatMap((step, index) => (uses(step) ? [{ number: index + 1, caption: step.caption }] : []))
    return steps.length > 0 ? [{ flowId: flow.id, name: flow.name, steps }] : []
  })
}
