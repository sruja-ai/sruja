import { stepsOf } from './flows.ts'
import { isNote } from './notes.ts'
import { throughBlock, traceOf } from './playback.ts'
import type { Flow, Model, Step } from './types.ts'

/*
 * The sequence read from a scenario: a lifeline for each block it touches, and a row for each step.
 * It is worked out from the diagram each time it is asked for, and nothing of it is written to the
 * file, so it cannot disagree with the scenario it comes from. Both the sheet on screen and the
 * exports are drawn from this, so the two never say different things.
 */

/** Diagrams available when reading a scenario that spans multiple levels. */
export type SequenceScope = {
  homeId: string
  diagrams: ReadonlyMap<string, Pick<Model, 'nodes' | 'edges' | 'flows'>>
}

/** One lifeline in the sequence, carrying which diagram and block it stands for. */
export type SequenceLifeline = {
  key: string
  diagramId: string
  blockId: string
}

/** One diagram's contiguous group of lifelines in a multi-level sequence. */
export type SequenceBand = {
  diagramId: string
  participants: string[]
}

/** One row of the sequence, in the order the steps play. */
export type SequenceRow =
  /** An arrow from the block at the tail of the step's connection to the one at its head. `waits` is a full arrow. */
  | { kind: 'message'; step: Step; from: string; to: string; waits: boolean; diagramId?: string }
  /** Words across the blocks named, or across the whole width when none are. */
  | { kind: 'note'; step: Step; across: string[]; diagramId?: string }
  /** Steps that play at the same time, the step itself first, each part drawn in the box. */
  | { kind: 'parallel'; step: Step; parts: SequenceRow[] }
  /** A box of its own: the step goes into the diagram the block named opens. */
  | { kind: 'into'; step: Step; through: string; targetDiagram?: string; diagramId?: string }
  /** Where a variant goes its own way: the rows before it are the steps it shares. */
  | { kind: 'branch' }

/** The sequence a scenario is read as. */
export type Sequence = {
  /** The blocks the scenario touches, grouped by diagram in order of first appearance. */
  participants: string[]
  /** Metadata for each lifeline key, keyed by entry in `participants`. */
  lifelines: ReadonlyMap<string, SequenceLifeline>
  /** Contiguous bands of lifelines, one per diagram touched. */
  bands: SequenceBand[]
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
function rowOf(
  model: Pick<Model, 'nodes' | 'edges'>,
  blocks: ReadonlySet<string>,
  step: Step,
  kept: ReadonlySet<string>,
  keyOf: (id: string) => string,
  diagramId?: string,
): SequenceRow {
  if (step.into === true) {
    const through = throughBlock(model, step, kept)
    if (through !== undefined) {
      const targetDiagram = model.nodes.find((node) => node.id === through)?.opens
      return {
        kind: 'into',
        step,
        through: keyOf(through),
        ...(targetDiagram !== undefined ? { targetDiagram } : {}),
        ...(diagramId !== undefined ? { diagramId } : {}),
      }
    }
  }
  if (step.parallel !== undefined && step.parallel.length > 0) {
    return {
      kind: 'parallel',
      step,
      parts: [
        rowOf(model, blocks, { ...step, parallel: undefined }, kept, keyOf, diagramId),
        ...step.parallel.map((part) => rowOf(model, blocks, part, kept, keyOf, diagramId)),
      ],
    }
  }
  const edge = step.edge === undefined ? undefined : model.edges.find((own) => own.id === step.edge)
  if (edge) {
    // A step that waits for an answer travels back towards where the connection came from, and is drawn full; one that sends, takes or streams is dashed.
    const back = step.type === 'response'
    return {
      kind: 'message',
      step,
      from: keyOf(back ? edge.to : edge.from),
      to: keyOf(back ? edge.from : edge.to),
      waits: back,
      ...(diagramId !== undefined ? { diagramId } : {}),
    }
  }
  const across = [...new Set([...(step.nodes ?? []), ...(step.failedNodes ?? [])])].filter((id) => blocks.has(id)).map(keyOf)
  return { kind: 'note', step, across, ...(diagramId !== undefined ? { diagramId } : {}) }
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

/** The sequence a scenario is read as: lifelines for the blocks it touches (across diagrams when `scope` is given), a row for each step, and where a block is crossed out. */
export function sequenceOf(model: Pick<Model, 'nodes' | 'edges' | 'flows'>, flow: Flow, scope?: SequenceScope): Sequence {
  const steps = stepsOf(model, flow)
  const shared = sharedSteps(model, flow)
  const homeId = scope?.homeId ?? ''
  const places = scope ? traceOf(homeId, steps, scope.diagrams) : null
  const singleKept = new Set(model.nodes.flatMap((node) => (node.opens === undefined ? [] : [node.opens])))
  const scopeKept = scope ? new Set(scope.diagrams.keys()) : singleKept

  const lifelines = new Map<string, SequenceLifeline>()
  const bandMap = new Map<string, string[]>()
  const bandOrder: string[] = []

  const keyFor = (diagramId: string, blockId: string) => (diagramId === homeId ? blockId : `${diagramId}:${blockId}`)
  const touch = (diagramId: string, blockIds: readonly string[], keyOf: (id: string) => string) => {
    for (const blockId of blockIds) {
      const key = keyOf(blockId)
      if (!lifelines.has(key)) {
        lifelines.set(key, { key, diagramId, blockId })
        if (!bandMap.has(diagramId)) {
          bandMap.set(diagramId, [])
          bandOrder.push(diagramId)
        }
        bandMap.get(diagramId)!.push(key)
      }
    }
  }

  const singleBlocks = blocksOf(model)
  const cache = new Map<string, ReadonlySet<string>>()
  const blocksIn = (diagramId: string, target: Pick<Model, 'nodes'>) => {
    if (!scope) return singleBlocks
    let cached = cache.get(diagramId)
    if (!cached) {
      cached = blocksOf(target)
      cache.set(diagramId, cached)
    }
    return cached
  }

  const rows: SequenceRow[] = []
  const downFrom: { id: string; at: number }[] = []
  const down = new Set<string>()

  steps.forEach((step, at) => {
    // A variant marks where it goes its own way: the rows before it are the steps it shares.
    if (shared > 0 && at === shared) rows.push({ kind: 'branch' })
    const place = places?.[at]
    const diagramId = place?.diagramId ?? homeId
    const targetModel = scope ? scope.diagrams.get(diagramId) : model
    const missing = place?.missing || targetModel === undefined
    let row: SequenceRow
    if (missing) {
      row = { kind: 'note', step, across: [] }
    } else {
      const targetBlocks = blocksIn(diagramId, targetModel)
      const keyOf = (id: string) => keyFor(diagramId, id)
      row = rowOf(targetModel, targetBlocks, step, scopeKept, keyOf, scope ? diagramId : undefined)
      for (const part of row.kind === 'parallel' ? row.parts : [row]) {
        if (part.kind === 'message') {
          const fromBlock = lifelines.get(part.from)?.blockId ?? (part.from.includes(':') ? part.from.split(':').slice(1).join(':') : part.from)
          const toBlock = lifelines.get(part.to)?.blockId ?? (part.to.includes(':') ? part.to.split(':').slice(1).join(':') : part.to)
          touch(diagramId, [fromBlock, toBlock], keyOf)
        } else if (part.kind === 'note') {
          const ids = (part.step.nodes ?? []).concat(part.step.failedNodes ?? []).filter((id) => targetBlocks.has(id))
          touch(diagramId, ids, keyOf)
        } else if (part.kind === 'into') {
          const ids = (part.step.nodes ?? []).filter((id) => targetBlocks.has(id))
          touch(diagramId, ids, keyOf)
        }
      }
      // Mark blocks crossed out from this row on, scoped to `diagramId`.
      const rowSteps = row.kind === 'branch' ? [] : row.kind === 'parallel' ? row.parts.map((part) => (part.kind === 'branch' ? undefined : part.step)) : [row.step]
      for (const item of rowSteps) {
        for (const id of item?.failedNodes ?? []) {
          if (!targetBlocks.has(id)) continue
          const key = keyOf(id)
          if (down.has(key)) continue
          down.add(key)
          downFrom.push({ id: key, at: rows.length })
        }
      }
    }
    rows.push(row)
  })

  const bands: SequenceBand[] = bandOrder.map((diagramId) => ({ diagramId, participants: bandMap.get(diagramId)! }))
  const participants = bands.flatMap((band) => band.participants)

  return { participants, lifelines, bands, rows, downFrom }
}
