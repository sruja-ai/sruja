import { stepsOf } from './flows.ts'
import type { Flow, Model, Step, StepType } from './types.ts'

/*
 * What one step of a flow puts on screen, worked out from the diagram. This is the whole of the
 * player's logic, with nothing from the canvas in it: the canvas only draws what this says.
 */

/** Maximum number of `into` levels a scenario can step down from its own diagram (spec 19, N.4). */
export const MAX_INTO_DEPTH = 3

/** One level entered via `into`: the parent diagram above, and its block whose marker opened the next diagram. */
export type TraceStop = { diagram: string; block: string }

/** Where a step sits in the system and which diagram it resolves against. */
export type StepPlace = {
  /** Which diagram the step belongs to (`homeId` when `step.diagram` is unset). */
  diagramId: string
  /** Levels below the scenario's own diagram (`0`..`MAX_INTO_DEPTH`). */
  depth: number
  /** The diagrams above this step, outermost first. */
  trail: readonly TraceStop[]
  /** True when the step names a diagram that is not kept here. */
  missing: boolean
  /** The block and target diagram this step goes into, when it does and `depth < MAX_INTO_DEPTH`. */
  into: { block: string; diagram: string } | null
}

/** The kinds of step that send a dot along a connection. A response sends it back the other way. */
const TRAVELS = new Set<StepType>(['message', 'response', 'timeout', 'retry', 'fallback'])

/** How a dot travels along a connection while a step plays: there and back, stopping, trying again, or turning back at a breaker. */
export type Travel = { edge: string; back: boolean; kind: 'call' | 'timeout' | 'retry' | 'breaker' }

/**
 * The dot's one run along a connection. The canvas draws it and the talk's timing reads it, so the
 * two cannot drift apart.
 */
export const TRAVEL_MS = 1600

/** How fast a caption is read when the talk advances by itself, in words a second. */
export const READ_WORDS_PER_SECOND = 2.5

/** The least a step stays on screen while the talk plays: a step with nothing to read is still seen. */
export const MIN_STEP_HOLD_MS = 800

/** The most a step stays on screen while the talk plays: a long caption is not waited out, and the reader can pause. */
export const MAX_STEP_HOLD_MS = 6000

/**
 * How long a step stays on screen while the talk plays by itself: the longer of its caption read at
 * `READ_WORDS_PER_SECOND` and the dot's run when a dot travels, within the floor and the cap. The
 * floor is the caller's: the embedded player holds every step at least `PLAYER_HOLD_FLOOR_MS`.
 */
export function stepHoldMs(frame: Pick<Frame, 'caption' | 'travelling'> & { step?: Step }, floorMs = MIN_STEP_HOLD_MS): number {
  const words = frame.caption.split(/\s+/).filter(Boolean).length
  const reading = (words / READ_WORDS_PER_SECOND) * 1000
  if (frame.step?.scene) return frame.step.scene.durationMs ?? Math.max(4000, Math.round(reading) + 1000)
  const motion = frame.travelling.length > 0 ? TRAVEL_MS : 0
  return Math.min(MAX_STEP_HOLD_MS, Math.max(floorMs, reading, motion))
}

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

/** A frame resolved across the diagrams of a system, carrying where in the system it sits. */
export type TraceFrame = Frame & {
  diagramId: string
  depth: number
  trail: readonly TraceStop[]
  missingDiagram?: string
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
 * Walks a scenario's steps across diagrams (`into` down up to `MAX_INTO_DEPTH`, `step.diagram`,
 * and `out` back up) and records where each step sits.
 */
export function traceOf(homeId: string, steps: readonly Step[], diagrams: ReadonlyMap<string, Pick<Model, 'nodes' | 'edges'>>): StepPlace[] {
  const kept = new Set(diagrams.keys())
  let stack: { child: string; parent: string; block: string }[] = []
  const places: StepPlace[] = []

  const openerIn = (diagramId: string, childId: string): string | undefined =>
    diagrams.get(diagramId)?.nodes.find((node) => node.opens === childId)?.id

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!
    const targetId = step.diagram ?? homeId
    const depthBefore = stack.length

    if (targetId === homeId) {
      stack = []
    } else {
      const ancestor = stack.findIndex((stop) => stop.child === targetId)
      if (ancestor !== -1) {
        stack = stack.slice(0, ancestor + 1)
      } else {
        // Stepping straight into another diagram (such as a sibling opened from an ancestor) unwinds to its opener.
        let attached = false
        for (let s = stack.length - 1; s >= 0; s--) {
          if (s + 1 >= MAX_INTO_DEPTH) continue
          const parent = stack[s]!.child
          const block = openerIn(parent, targetId)
          if (block !== undefined) {
            stack = [...stack.slice(0, s + 1), { child: targetId, parent, block }]
            attached = true
            break
          }
        }
        if (!attached) {
          const homeOpener = openerIn(homeId, targetId)
          stack = homeOpener !== undefined ? [{ child: targetId, parent: homeId, block: homeOpener }] : []
        }
      }
    }

    const targetModel = diagrams.get(targetId)
    const missing = targetModel === undefined
    let into: StepPlace['into'] = null
    if (!missing && step.into === true && stack.length < MAX_INTO_DEPTH) {
      const block = throughBlock(targetModel, step, kept)
      const diagram = block === undefined ? undefined : targetModel.nodes.find((node) => node.id === block)?.opens
      if (block !== undefined && diagram !== undefined) into = { block, diagram }
    }

    const trail: TraceStop[] = stack.map(({ parent, block }) => ({ diagram: parent, block }))
    places.push({ diagramId: targetId, depth: stack.length, trail, missing, into })

    // If `out` was placed on the leaving step inside a child diagram (rather than the returning
    // step in the parent), pop one level after this step; otherwise `targetId` already popped above.
    if (step.out === true && stack.length > 0 && stack.length === depthBefore) {
      stack = stack.slice(0, -1)
    }
    if (into !== null && steps[i + 1]?.diagram === into.diagram) {
      stack = [...stack, { child: into.diagram, parent: targetId, block: into.block }]
    }
  }

  return places
}

function emptyFrame(index: number, step?: Step, caption = ''): Frame {
  return { step, index, whole: true, lit: new Set(), down: new Set(), travelling: [], caption, into: null }
}

/** The parts that play with a step: the step itself and every step of its parallel groups, the groups inside them included. */
function partsOf(step: Step): Step[] {
  const parts: Step[] = []
  const gather = (step: Step): void => {
    parts.push(step)
    for (const part of step.parallel ?? []) gather(part)
  }
  gather(step)
  return parts
}

function buildFrame(
  model: Pick<Model, 'nodes' | 'edges'>,
  step: Step,
  index: number,
  kept: ReadonlySet<string>,
  parts: readonly Step[],
  matchesTarget: (part: Step) => boolean,
  allowInto = true,
): Frame {
  const blocks = new Set(model.nodes.map((node) => node.id))
  const lit = new Set<string>()
  const down = new Set<string>()
  const travelling: Travel[] = []

  for (const part of parts) {
    if (!matchesTarget(part)) continue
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
  const into = allowInto && step.into === true && matchesTarget(step) ? throughBlock(model, step, kept) : undefined
  return {
    step,
    index,
    // An intro or a conclusion shows the whole diagram, unless it goes into another one: the view then rests on what the step lights first.
    whole: !step.scene && (step.type === 'intro' || step.type === 'conclusion') && into === undefined,
    lit,
    down,
    travelling,
    // Every part reads its line, a part of another diagram included: it is shown as words alone.
    caption: parts.map((part) => part.caption).join('\n'),
    ...(actor === undefined ? {} : { actor }),
    into: into ?? null,
  }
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
  if (!step) return emptyFrame(index < 0 ? -1 : steps.length)
  return buildFrame(model, step, index, kept, partsOf(step), (part) => part.diagram === undefined)
}

/**
 * Resolves a step of a multi-level flow against every diagram kept in `diagrams`, supporting
 * `step.diagram`, `into` up to depth `MAX_INTO_DEPTH`, `out`, and missing diagrams.
 */
export function frameAt(homeId: string, diagrams: ReadonlyMap<string, Pick<Model, 'nodes' | 'edges' | 'flows'>>, flow: Flow, index: number): TraceFrame {
  const home = diagrams.get(homeId)
  if (!home) return { ...emptyFrame(index < 0 ? -1 : 0), diagramId: homeId, depth: 0, trail: [] }

  const steps = stepsOf(home, flow)
  const step = steps[index]
  if (!step) return { ...emptyFrame(index < 0 ? -1 : steps.length), diagramId: homeId, depth: 0, trail: [] }

  const places = traceOf(homeId, steps, diagrams)
  const place = places[index]!
  const targetModel = diagrams.get(place.diagramId)
  if (place.missing || !targetModel) {
    const playing = partsOf(step)
    return {
      ...emptyFrame(index, step, playing.map((part) => part.caption).join('\n')),
      ...(step.actor === undefined ? {} : { actor: step.actor }),
      diagramId: place.diagramId,
      depth: place.depth,
      trail: place.trail,
      missingDiagram: place.diagramId,
    }
  }

  const kept = new Set(diagrams.keys())
  const frame = buildFrame(targetModel, step, index, kept, partsOf(step), (part) => (part.diagram ?? homeId) === place.diagramId, place.depth < MAX_INTO_DEPTH)
  return { ...frame, diagramId: place.diagramId, depth: place.depth, trail: place.trail }
}

/**
 * The frame a step of a scenario plays on the diagram it is shown in, `homeId`, without following
 * it into another one. The step's parts that name this diagram, or no diagram, play; those naming
 * another one are shown as words alone and counted in `elsewhere`. A step with no part here shows
 * the whole diagram, its caption the only telling of it. A block or a connection that is not in
 * the diagram is skipped, so the step still plays.
 */
export function homeFrameOf(model: Pick<Model, 'nodes' | 'edges'>, homeId: string, step: Step, index: number): { frame: Frame; elsewhere: number } {
  const parts = partsOf(step)
  const local = parts.filter((part) => (part.diagram ?? homeId) === homeId)
  const elsewhere = parts.length - local.length
  if (local.length === 0) return { frame: { ...emptyFrame(index, step, parts.map((part) => part.caption).join('\n')), whole: true }, elsewhere }
  return { frame: buildFrame(model, step, index, linkedDiagrams(model), parts, (part) => (part.diagram ?? homeId) === homeId), elsewhere }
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
