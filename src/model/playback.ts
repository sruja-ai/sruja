import { stepsOf } from './flows.ts'
import type { Flow, Model, Step, StepType } from './types.ts'

/*
 * What one step of a flow puts on screen, worked out from the diagram. This is the whole of the
 * player's logic, with nothing from the canvas in it: the canvas only draws what this says.
 */

/** The kinds of step that send a dot along a connection. A response sends it back the other way. */
const TRAVELS = new Set<StepType>(['message', 'response', 'timeout', 'retry', 'fallback'])

/** How a dot travels along a connection while a step plays: there and back, stopping, trying again, or turning back at a breaker. */
export type Travel = { edge: string; back: boolean; kind: 'call' | 'timeout' | 'retry' | 'breaker' }

/** What is on screen for one step of a flow: what is lit, what is down, where a dot travels, and what is read. */
export type Frame = {
  /** The step shown. Nothing before the first step and after the last, when the diagram is shown as it is. */
  step: Step | undefined
  /** Where the step is in the flow, from 0. Before the first step it is -1, and after the last it is the number of steps. */
  index: number
  /** Whether the diagram is shown as it is, with nothing dimmed: before the start, after the end, and for an intro or a conclusion. */
  whole: boolean
  /** The blocks lit up. Everything else is dimmed, unless the whole diagram is shown. */
  lit: ReadonlySet<string>
  /** The blocks shown as down, with a cross. */
  down: ReadonlySet<string>
  /** The connections a dot travels along. */
  travelling: readonly Travel[]
  /** What the audience reads: one line for each step that plays now, and nothing when a caption is still to be written. */
  caption: string
  /** Who is acting. */
  actor?: string
  /** The block whose diagram this step goes into, when it does. Nothing for a step that stays in this diagram. */
  into: string | null
}

/**
 * The block a step marked to go into another diagram goes in through: the first one it lights that
 * is in the diagram and opens one of `kept`. Nothing when it lights no such block, so a step whose
 * diagram was removed plays as an ordinary step.
 */
export function throughBlock(model: Pick<Model, 'nodes'>, step: Pick<Step, 'nodes'>, kept: ReadonlySet<string>): string | undefined {
  return (step.nodes ?? []).find((id) => {
    const opens = model.nodes.find((node) => node.id === id)?.opens
    return opens !== undefined && kept.has(opens)
  })
}

/**
 * The frame for a step of a flow. The steps of a parallel group play with their parent, so what
 * they light up and travel along is added to it. A block or a connection that is not in the
 * diagram is skipped: the flow still plays. `kept` names the diagrams that are kept here: a step
 * goes into another one only through a block that opens one of them. When they are not named,
 * every link counts.
 */
export function frameOf(model: Pick<Model, 'flows' | 'nodes' | 'edges'>, flow: Flow, index: number, kept: ReadonlySet<string> = linkedDiagrams(model)): Frame {
  const steps = stepsOf(model, flow)
  const step = steps[index]
  if (!step) {
    return { step: undefined, index: index < 0 ? -1 : steps.length, whole: true, lit: new Set(), down: new Set(), travelling: [], caption: '', into: null }
  }

  const blocks = new Set(model.nodes.map((node) => node.id))
  const lit = new Set<string>()
  const down = new Set<string>()
  const travelling: Travel[] = []
  const playing = [step, ...(step.parallel ?? [])]

  for (const part of playing) {
    for (const id of part.nodes ?? []) if (blocks.has(id)) lit.add(id)
    for (const id of part.failedNodes ?? []) if (blocks.has(id)) down.add(id)
    if (part.edge === undefined) continue
    const edge = model.edges.find((candidate) => candidate.id === part.edge)
    // A connection that is not in the diagram cannot be travelled or lit.
    if (!edge) continue
    lit.add(edge.from)
    lit.add(edge.to)
    if (TRAVELS.has(part.type)) {
      // A timeout stops with its clock filling; a try again repeats; a fallback through a breaker turns back at once; everything else goes there and back.
      const kind: Travel['kind'] = part.type === 'timeout' ? 'timeout' : part.type === 'retry' ? 'retry' : part.type === 'fallback' && edge.props.circuitBreaker === true ? 'breaker' : 'call'
      travelling.push({ edge: edge.id, back: part.type === 'response', kind })
    }
  }

  const actor = step.actor
  // A step that goes into the diagram a block opens does so through the first block it lights that opens one kept here.
  const into = step.into === true ? throughBlock(model, step, kept) : undefined
  return {
    step,
    index,
    // An intro or a conclusion shows the whole diagram, unless it goes into another one: the view then rests on what the step lights first.
    whole: (step.type === 'intro' || step.type === 'conclusion') && into === undefined,
    lit,
    down,
    travelling,
    caption: playing.map((part) => part.caption).join('\n'),
    ...(actor === undefined ? {} : { actor }),
    into: into ?? null,
  }
}

/** The diagrams that blocks of this diagram open. */
function linkedDiagrams(model: Pick<Model, 'nodes'>): ReadonlySet<string> {
  return new Set(model.nodes.flatMap((node) => (node.opens === undefined ? [] : [node.opens])))
}

/** What a frame asks of the canvas, so the canvas has no logic of its own. */
export type Spot = {
  /** The blocks dimmed. A group stays clear while something inside it is lit or down. */
  dimmedBlocks: ReadonlySet<string>
  /** The connections dimmed: every one a dot does not travel along, except those joining two lit blocks. */
  dimmedLinks: ReadonlySet<string>
  lit: ReadonlySet<string>
  down: ReadonlySet<string>
  /** The connections a dot travels along, each with how it travels: there and back, stopping, trying again, or turning back at a breaker. */
  travelling: ReadonlyMap<string, Travel>
}

/** Works out what a frame asks of a diagram. When the whole diagram is shown, nothing is dimmed. */
export function spotOf(model: Pick<Model, 'nodes' | 'edges'>, frame: Frame): Spot {
  const travelling = new Map(frame.travelling.map((travel) => [travel.edge, travel]))
  if (frame.whole) return { dimmedBlocks: new Set(), dimmedLinks: new Set(), lit: frame.lit, down: frame.down, travelling }

  // A group is dimmed only when nothing inside it, or inside a group within it, is lit or down.
  const parentOf = new Map(model.nodes.filter((node) => node.parent !== undefined).map((node) => [node.id, node.parent ?? '']))
  const clear = new Set([...frame.lit, ...frame.down])
  for (const id of clear) {
    for (let above = parentOf.get(id); above !== undefined && !clear.has(above); above = parentOf.get(above)) clear.add(above)
  }

  return {
    dimmedBlocks: new Set(model.nodes.filter((node) => !clear.has(node.id)).map((node) => node.id)),
    dimmedLinks: new Set(
      model.edges.filter((edge) => !travelling.has(edge.id) && !(frame.lit.has(edge.from) && frame.lit.has(edge.to))).map((edge) => edge.id),
    ),
    lit: frame.lit,
    down: frame.down,
    travelling,
  }
}
