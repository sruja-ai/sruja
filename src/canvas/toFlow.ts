import { MarkerType } from '@xyflow/react'
import type { Edge, Node } from '@xyflow/react'
import { outlineOf } from '../model/blockShapes.ts'
import type { BlockShape } from '../model/blockShapes.ts'
import { callOf, describeConnection, wordsOf } from '../model/connections.ts'
import { depthOf, kindOf, parentsFirst, storedOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import { blockSummary } from '../model/summary.ts'
import { lineOf } from '../model/lines.ts'
import type { Travel } from '../model/playback.ts'
import type { Layout, LineStyle, Model, ModelNode } from '../model/types.ts'
import { isKindOf, typeLabel } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Finding, Severity } from '../rules/types.ts'
import { routesOf } from './routing.ts'
import type { BadgeReach, Route } from './routing.ts'
import type { DifferenceMark } from './comparisonMarks.ts'

/**
 * Translates the diagram into what React Flow draws. Nothing here is stored: the model is the
 * single source of truth, and these functions are called again whenever it or the selection
 * changes.
 */

/** How many open questions a block carries, how severe the most serious of them is, and whether any is a blocking invariant. */
type Questions = { count: number; severity: Severity; blocking?: boolean }

/** Which way a connection carries a dot for the step on show: out towards its target, or back towards its source. */
type Going = 'call' | 'back' | 'timeout' | 'retry' | 'breaker'

/** How an element is drawn while a proposal is previewed: a ghost of what Accept would add, or what it would take away. */
export type PreviewMark = 'added' | 'removed'

export type BlockFlowNode = Node<{ questions: Questions | null; reaches?: BadgeReach[]; shape?: BlockShape; preview?: PreviewMark; ghost?: { node: ModelNode; layout: Layout } }, 'block'>
/** A group carries nothing of its own: it reads its name and kind from the diagram store, as a block does. */
export type GroupFlowNode = Node<Record<string, never>, 'group'>
/** A note, likewise: it reads its words from the diagram store. */
export type NoteFlowNode = Node<Record<string, never>, 'note'>
export type DiagramFlowNode = BlockFlowNode | GroupFlowNode | NoteFlowNode
/**
 * What a connection needs to be drawn: whether it waits, how its line runs, the words on it, the line worked out for it, how many open
 * questions there are about it, and whether a dot travels along it. The words are the label, or else what the connection says it does.
 */
export type LinkFlowEdge = Edge<{
  call: string
  line: LineStyle
  label: string
  /** True when the words come from what the connection says it does, and not from a label someone wrote. */
  derived: boolean
  route: Route | null
  questions: Questions | null
  going?: Going
  /** The step the motion belongs to. It keys the moving dot, so choosing the step again begins it again. */
  playKey?: string
  /** How the connection differs from the design on comparison. */
  difference?: DifferenceMark
  /** How the connection is drawn while a proposal is previewed, as a block is. */
  preview?: PreviewMark
}, 'flow'>

/** The canvas elements and connection label boxes shared by the original drawing and its preview. */
export type DrawnFlow = { nodes: DiagramFlowNode[]; edges: LinkFlowEdge[]; words: Rect[] }

/** How blocks are marked beyond the selection. Each set names blocks by id. */
export type NodeMarks = {
  statedOnly?: boolean
  /** Outside the highlighted layer, or not part of the step on show. */
  dimmed?: ReadonlySet<string>
  /** Sitting on top of something else. */
  overlapping?: ReadonlySet<string>
  /** Lit up by the step on show. */
  lit?: ReadonlySet<string>
  /** Shown as out of action by the step on show. */
  down?: ReadonlySet<string>
  /** Differing from the design on comparison. */
  differing?: ReadonlyMap<string, DifferenceMark>
  /** Directly connected to the single selected block. */
  neighbour?: ReadonlySet<string>
}

/** How connections are marked beyond the selection. */
export type LinkMarks = {
  /** By id: outside the highlighted layer, or not part of the step on show. */
  dimmed?: ReadonlySet<string>
  /** The connections carrying a dot for the step on show, each with how the dot travels. */
  travelling?: ReadonlyMap<string, Travel>
  /** The step on show, if any: the mark a connection's motion is begun again by. */
  playing?: string | null
  /** Differing from the design on comparison. */
  differing?: ReadonlyMap<string, DifferenceMark>
  /** Connected directly to the single selected block. */
  neighbour?: ReadonlySet<string>
}

const DIFFERENCE_WORDS: Record<DifferenceMark, string> = { 'only-here': 'only in this design', changed: 'set differently in the other design' }

export function toFlowNodes(model: Model, selected: ReadonlySet<string>, findings: readonly Finding[] = [], marks: NodeMarks = {}, packs: readonly PackManifest[] = [], reaches: ReadonlyMap<string, BadgeReach[]> = new Map()): DiagramFlowNode[] {
  const questions = questionsByTarget(findings)
  // Groups sit behind everything else, and a group inside another one behind that.
  const depth = new Map<string, number>()

  // The list is read top down, so a group is always drawn before what is inside it.
  return parentsFirst(model.nodes).map((node): DiagramFlowNode => {
    const { x, y, w, h } = storedOf(model, node.id)
    const down = marks.down?.has(node.id) === true
    const asked = questions.get(node.id)
    const difference = marks.differing?.get(node.id)
    const isSelected = selected.has(node.id)
    const kind = kindOf(node)
    const summary = isKindOf(packs, node.type, 'service') ? blockSummary(packs, node.type, node.props, node.evidence, marks.statedOnly ? 'stated' : 'full') : ''
    const common = {
      id: node.id,
      position: { x, y },
      // The size is styled and declared, and given as measured too, so React Flow knows it before the block is
      // measured. It is what keeps a block measured whenever the diagram is drawn again: without it, a block that
      // changed would lose what was measured of it (where its link dots sit), wait to be measured anew, and take
      // its connections off the canvas until a frame is drawn.
      width: w,
      height: h,
      measured: { width: w, height: h },
      style: { width: w, height: h },
      selected: isSelected,
      // A locked block stays where it is put. Any other one follows the "nodesDraggable" setting of the canvas.
      draggable: node.locked ? false : undefined,
      // For screen readers: the name, what kind of thing it is — for a block, its type, as the palette names it — how many open questions it carries, when it has notes, and when a step shows it as out of action. A note's words are capped, as they may run on.
      ariaLabel: `${kind === 'note' ? spoken(node.name) : node.name}, ${kind === 'block' ? `${typeLabel(packs, node.type)}, ` : ''}${kind}${summary ? `, ${summary.replaceAll(' · ', ', ')}` : ''}${asked ? `, ${asked.count} open ${asked.count === 1 ? 'question' : 'questions'}` : ''}${node.notes ? ', with notes' : ''}${down ? ', out of action' : ''}${difference ? `, ${DIFFERENCE_WORDS[difference]}` : ''}, ${isSelected ? 'selected' : 'not selected'}`,
      // A block inside a group is placed relative to that group.
      ...(node.parent === undefined ? {} : { parentId: node.parent }),
    }
    // While a layer is highlighted or a step is on show, everything else is dimmed. What covers something else is marked, so it can be found.
    const classNames = [marks.dimmed?.has(node.id) ? 'is-dimmed' : null, marks.neighbour?.has(node.id) ? 'is-focus-neighbour' : null, marks.overlapping?.has(node.id) ? 'is-overlapping' : null, marks.lit?.has(node.id) ? 'is-lit' : null, down ? 'is-down' : null, difference ? `is-${difference}` : null]
    const shade = classNames.filter(Boolean).join(' ')
    const marked = shade ? { className: shade } : {}
    if (kind === 'block') {
      const badgeReaches = reaches.get(node.id)
      const shape = outlineOf(model, node)
      return {
        ...common,
        ...marked,
        type: 'block',
        data: { ...(shape === 'card' ? {} : { shape }), questions: questions.get(node.id) ?? null, ...(badgeReaches && badgeReaches.length > 0 ? { reaches: badgeReaches } : {}) },
      }
    }
    // A note carries no question, and is drawn with the blocks rather than behind them.
    if (kind === 'note') return { ...common, ...marked, type: 'note', data: {} }

    if (!depth.has(node.id)) depth.set(node.id, depthOf(model, node.id))
    return { ...common, ...marked, type: 'group', zIndex: -(depth.get(node.id)! + 1), data: {} }
  })
}

/** How long a note's words may run in a label for screen readers. */
const SPOKEN_MOST = 80

/** A note's words for screen readers: the first of what it says, and an ellipsis where there is more. */
function spoken(text: string): string {
  const said = text.trim()
  return said === '' ? 'empty' : said.length > SPOKEN_MOST ? `${said.slice(0, SPOKEN_MOST).trimEnd()}…` : said
}

export function toFlowEdges(
  model: Model,
  selected: ReadonlySet<string>,
  marks: LinkMarks = {},
  // The lines are worked out once for the whole diagram; whoever has them already hands them over.
  routes: ReadonlyMap<string, Route> = routesOf(model),
  // The open questions, so that a connection they are about carries how many of them there are, as a block does.
  findings: readonly Finding[] = [],
): LinkFlowEdge[] {
  const questions = questionsByTarget(findings)
  const nameOf = (id: string) => model.nodes.find((node) => node.id === id)?.name ?? id
  return model.edges.map((edge) => {
    const isSelected = selected.has(edge.id)
    const dimmed = marks.dimmed?.has(edge.id) === true
    const carries = marks.travelling?.get(edge.id)
    const asked = questions.get(edge.id)
    const difference = marks.differing?.get(edge.id)
    const going = carries === undefined ? undefined : carries.back ? 'back' : carries.kind
    const neighbour = marks.neighbour?.has(edge.id) === true
    const classNames = [dimmed ? 'is-dimmed' : null, neighbour ? 'is-focus-neighbour' : null, going === undefined ? null : 'is-travelling', going === 'back' ? 'is-travelling-back' : null, difference ? `is-${difference}` : null]
    // React Flow turns this into an arrowhead at the end of the line, in the colour given. A connection carrying a dot back
    // the other way has its arrowhead at the start instead, pointing the way the dot goes.
    const arrow = { type: MarkerType.ArrowClosed, width: 16, height: 16 }
    const colour = isSelected || neighbour || carries !== undefined || difference ? 'var(--accent)' : 'var(--link-arrow)'
    return {
      id: edge.id,
      type: 'flow',
      source: edge.from,
      target: edge.to,
      selected: isSelected,
      ...(classNames.filter(Boolean).length === 0 ? {} : { className: classNames.filter(Boolean).join(' ') }),
      // A dimmed connection loses its arrowhead: it is drawn apart from the line and would stay at full strength.
      markerEnd: dimmed || going === 'back' ? undefined : { ...arrow, color: colour },
      ...(going === 'back' ? { markerStart: { ...arrow, color: colour, orient: 'auto-start-reverse' } } : {}),
      // For screen readers: what it joins, said as a sentence in the names on the canvas, and how many open questions there are about it.
      ariaLabel: `Connection: ${describeConnection(edge, nameOf(edge.from), nameOf(edge.to))}${asked ? `, ${asked.count} open ${asked.count === 1 ? 'question' : 'questions'}` : ''}${difference ? `, ${DIFFERENCE_WORDS[difference]}` : ''}, ${isSelected ? 'selected' : 'not selected'}`,
      data: {
        call: callOf(edge),
        line: lineOf(edge),
        label: wordsOf(edge),
        derived: !edge.label?.trim(),
        route: routes.get(edge.id) ?? null,
        questions: asked ?? null,
        ...(going === undefined ? {} : { going }),
        ...(marks.playing === undefined || marks.playing === null ? {} : { playKey: marks.playing }),
        ...(difference ? { difference } : {}),
      },
    }
  })
}

/** Findings arrive most severe first, so the first one found for a target is the most severe. */
function questionsByTarget(findings: readonly Finding[]): Map<string, Questions> {
  const byTarget = new Map<string, Questions>()
  for (const finding of findings) {
    const seen = byTarget.get(finding.targetId)
    const blocking = finding.kind === 'invariant'
    byTarget.set(
      finding.targetId,
      seen
        ? { ...seen, count: seen.count + 1, ...(seen.blocking || blocking ? { blocking: true } : {}) }
        : { count: 1, severity: finding.severity, ...(blocking ? { blocking: true } : {}) },
    )
  }
  return byTarget
}

/** Groups do not support aria-selected. Use the same selection text for focus and the live region. */
export function selectionAnnouncement(nodes: DiagramFlowNode[], edges: LinkFlowEdge[]): string {
  let count = 0
  let label = ''
  for (const items of [nodes, edges]) {
    for (const item of items) {
      if (!item.selected) continue
      count++
      label = item.ariaLabel ?? ''
    }
  }
  if (count === 0) return 'Nothing selected'
  return count === 1 ? label : `${count} items selected`
}
