import { stepsOf } from './flows.ts'
import { isNote } from './notes.ts'
import { throughBlock } from './playback.ts'
import type { Flow, Model, Step } from './types.ts'

/*
 * The sequence read from a scenario: a lifeline for each block it touches, and a row for each step.
 * It is worked out from the diagram each time it is asked for, and nothing of it is written to the
 * file, so it cannot disagree with the scenario it comes from. Both the sheet on screen and the
 * exports are drawn from this, so the two never say different things.
 */

/** One row of the sequence, in the order the steps play. */
export type SequenceRow =
  /** An arrow from the block at the tail of the step's connection to the one at its head. `waits` is a full arrow. */
  | { kind: 'message'; step: Step; from: string; to: string; waits: boolean }
  /** Words across the blocks named, or across the whole width when none are. */
  | { kind: 'note'; step: Step; across: string[] }
  /** Steps that play at the same time, the step itself first, each part drawn in the box. */
  | { kind: 'parallel'; step: Step; parts: SequenceRow[] }
  /** A box of its own: the step goes into the diagram the block named opens. */
  | { kind: 'into'; step: Step; through: string }
  /** Where a variant goes its own way: the rows before it are the steps it shares. */
  | { kind: 'branch' }

/** The sequence a scenario is read as. */
export type Sequence = {
  /** The blocks the scenario touches, in the order of first appearance. Notes are not blocks, and are never named. */
  participants: string[]
  /** One row per step, with a branch row where a variant goes its own way. */
  rows: SequenceRow[]
  /** A block crossed out from a row on, each said once, at the first row that marks it down. */
  downFrom: { id: string; at: number }[]
}

/** The blocks of the model, by id, so a step's names can be told from what is not in the drawing. */
function blocksOf(model: Pick<Model, 'nodes'>): Set<string> {
  return new Set(model.nodes.filter((node) => !isNote(node)).map((node) => node.id))
}

/** The row one step is drawn as. One that goes into another diagram is a box of its own; one whose diagram is gone plays as an ordinary step. */
function rowOf(model: Pick<Model, 'nodes' | 'edges'>, blocks: ReadonlySet<string>, step: Step): SequenceRow {
  if (step.into === true) {
    const through = throughBlock(model, step, new Set(model.nodes.flatMap((node) => (node.opens === undefined ? [] : [node.opens]))))
    if (through !== undefined) return { kind: 'into', step, through }
  }
  if (step.parallel !== undefined && step.parallel.length > 0) {
    return { kind: 'parallel', step, parts: [rowOf(model, blocks, { ...step, parallel: undefined }), ...step.parallel.map((part) => rowOf(model, blocks, part))] }
  }
  const edge = step.edge === undefined ? undefined : model.edges.find((own) => own.id === step.edge)
  if (edge) {
    // A step that waits for an answer travels back towards where the connection came from, and is drawn full; one that sends, takes or streams is dashed.
    const back = step.type === 'response'
    return { kind: 'message', step, from: back ? edge.to : edge.from, to: back ? edge.from : edge.to, waits: back }
  }
  const across = [...new Set([...(step.nodes ?? []), ...(step.failedNodes ?? [])])].filter((id) => blocks.has(id))
  return { kind: 'note', step, across }
}

/** How many steps of a variant belong to the flow it varies. One whose flow, or whose step to branch after, is gone shares nothing. */
function sharedSteps(model: Pick<Model, 'flows'>, flow: Flow): number {
  if (flow.base === undefined) return 0
  const base = (model.flows ?? []).find((own) => own.id === flow.base)
  if (!base) return 0
  const all = stepsOf(model, base)
  const until = flow.branchAfter === undefined ? all.length : all.findIndex((step) => step.id === flow.branchAfter) + 1
  return until
}

/** The sequence a scenario is read as: lifelines for the blocks it touches, a row for each step, and where a block is crossed out. */
export function sequenceOf(model: Pick<Model, 'nodes' | 'edges' | 'flows'>, flow: Flow): Sequence {
  const blocks = blocksOf(model)
  const steps = stepsOf(model, flow)
  const shared = sharedSteps(model, flow)

  const participants: string[] = []
  const touch = (ids: readonly string[]) => {
    for (const id of ids) if (blocks.has(id) && !participants.includes(id)) participants.push(id)
  }

  const rows: SequenceRow[] = []
  steps.forEach((step, at) => {
    // A variant marks where it goes its own way: the rows before it are the steps it shares.
    if (shared > 0 && at === shared) rows.push({ kind: 'branch' })
    const row = rowOf(model, blocks, step)
    rows.push(row)
    for (const part of row.kind === 'parallel' ? row.parts : [row]) {
      if (part.kind === 'message') touch([part.from, part.to])
      else if (part.kind === 'note') touch(part.across)
      else if (part.kind === 'into') touch(part.step.nodes ?? [])
    }
  })

  // A block is crossed out from the first row that marks it down. Rows carry their step, so a
  // branch row cannot put the crossing in the wrong place.
  const downFrom: { id: string; at: number }[] = []
  const down = new Set<string>()
  rows.forEach((row, at) => {
    // The step a part of a box of at-the-same-time steps belongs to marks its own down from this row on, as any step does.
    const steps: (Step | undefined)[] = row.kind === 'branch' ? [] : row.kind === 'parallel' ? row.parts.map((part) => (part.kind === 'branch' ? undefined : part.step)) : [row.step]
    for (const step of steps) {
      for (const id of step?.failedNodes ?? []) {
        if (!blocks.has(id) || down.has(id)) continue
        down.add(id)
        downFrom.push({ id, at })
      }
    }
  })

  return { participants, rows, downFrom }
}
