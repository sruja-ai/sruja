import { drawingDifferences } from '../io/drawingDifferences.ts'
import type { Design } from '../io/drawingDifferences.ts'
import type { Model, ModelEdge } from '../model/types.ts'

/** How a block or connection of the open diagram differs from the design it is compared with. */
export type DifferenceMark = 'only-here' | 'changed'

export type ComparisonMarks = {
  /** By id in the open diagram. */
  blocks: ReadonlyMap<string, DifferenceMark>
  connections: ReadonlyMap<string, DifferenceMark>
  /** What is the same in both designs. Empty when nothing here differs, so the diagram is not dimmed as a whole. */
  dimmed: { blocks: ReadonlySet<string>; connections: ReadonlySet<string> }
  counts: { onlyHere: number; changed: number; onlyThere: number }
}

/** Keep the other design and the diff code together in the on-demand Compare sheet. */
export function compareWith(other: Design, showSources = false) {
  return (mine: Design) => comparisonMarks(mine, other, showSources)
}

/** Returns what to mark on the open diagram when it is compared with another design. */
export function comparisonMarks(mine: Design, other: Design, showSources = false): ComparisonMarks {
  const { onlyInMine, onlyInOther, changed } = drawingDifferences(mine, other, showSources)
  const marksOf = (onlyHere: readonly { id: string }[], kind: 'block' | 'connection') =>
    new Map<string, DifferenceMark>([
      ...onlyHere.map((row) => [row.id, 'only-here'] as const),
      ...changed.filter((row) => row.kind === kind).map((row) => [row.mineId, 'changed'] as const),
    ])
  const blocks = marksOf(onlyInMine.blocks, 'block')
  const connections = marksOf(onlyInMine.connections, 'connection')
  const anyMarked = blocks.size + connections.size > 0
  // Both ends of a marked connection stay readable, since the connection means nothing without them.
  const ends = endsOf(mine.model.edges, connections)
  return {
    blocks,
    connections,
    dimmed: {
      blocks: new Set(anyMarked ? mine.model.nodes.filter((node) => !blocks.has(node.id) && !ends.has(node.id)).map((node) => node.id) : []),
      connections: new Set(anyMarked ? mine.model.edges.filter((edge) => !connections.has(edge.id)).map((edge) => edge.id) : []),
    },
    counts: {
      onlyHere: onlyInMine.blocks.length + onlyInMine.connections.length,
      changed: changed.length,
      onlyThere: onlyInOther.blocks.length + onlyInOther.connections.length,
    },
  }
}

/** Returns the blocks to bring into view: those marked, and both ends of each marked connection. */
export function markedBlocks(model: Model, marks: ComparisonMarks): string[] {
  return [...new Set([...marks.blocks.keys(), ...endsOf(model.edges, marks.connections)])]
}

function endsOf(edges: readonly ModelEdge[], marked: ReadonlyMap<string, DifferenceMark>): Set<string> {
  return new Set(edges.filter((edge) => marked.has(edge.id)).flatMap((edge) => [edge.from, edge.to]))
}
