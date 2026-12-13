import type { Rule } from '../../rules/types.ts'

/** Why a stand-in that nothing is joined to is pointed out. */
const WHY = 'stands for something drawn in full in another diagram, and nothing in here is joined to it, so whatever reaches it or waits on it has no part of the program behind it.'

/** A stand-in at the edge with nothing in the diagram joined to it. The connection is drawn, and no part of the program has it. */
export const standInUnjoined: Rule = {
  id: 'cd-stand-in-unjoined',
  severity: 'info',
  inside: true,
  question: 'What in here takes this?',
  why: `This block ${WHY}`,
  suggestion: 'Join it to the part of the program that takes what it brings or asks for, or take it away if nothing here does.',
  evaluate: ({ nodes, edges, isA, raise }) => {
    // Asked once the diagram has a component, so a diagram just begun is not asked.
    if (!nodes.some((node) => isA(node, 'component'))) return []
    // What is in the diagram itself: a stand-in is a block of another diagram, so one joined only to another is joined to nothing here.
    const inHere = new Set(nodes.filter((node) => node.standIn !== true).map((node) => node.id))
    return nodes
      .filter((node) => node.standIn === true && !edges.some((edge) => (edge.from === node.id && inHere.has(edge.to)) || (edge.to === node.id && inHere.has(edge.from))))
      .flatMap((node) => raise([node], { why: `${node.name} ${WHY}` }))
  },
}
