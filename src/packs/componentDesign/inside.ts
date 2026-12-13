import { interactionOf } from '../../model/connections.ts'
import type { ModelEdge } from '../../model/types.ts'

/*
 * What the questions of the pack share: what counts as depending on something, and how blocks are named in a sentence.
 */

/** Whether a line is a dependency: the block at its tail needs the block at its head. A line that sends or streams is not one, since the block it reaches does not know the one that sends. */
export function isADependency(edge: Pick<ModelEdge, 'props'>): boolean {
  return ['depends', 'call', 'implements', 'reads', 'writes', 'read-write'].includes(interactionOf(edge))
}

/** A list in a sentence: "a", "a and b", "a, b and c". */
export function listed(names: readonly string[]): string {
  if (names.length < 2) return names.join('')
  return names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
