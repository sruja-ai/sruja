import { isGroup } from '../../model/groups.ts'
import type { Rule } from '../../rules/types.ts'
import { listed } from './inside.ts'

/** What is left to each part that goes out by itself, where one adapter would keep it once. */
const WHY = 'What a program needs on the way out, such as a time to wait, a retry and what to do when no answer comes, is kept in one place by an adapter. A part that goes out by itself has to keep it too, and some of it is left out.'

/** A component with a line of its own to something outside the program. Going out is where a program meets what it does not control, and an adapter is where that is kept. */
export const goingOut: Rule = {
  id: 'cd-going-out',
  severity: 'info',
  inside: true,
  question: 'What does going out from here leave out?',
  why: `This component goes out to something outside the program itself. ${WHY}`,
  suggestion: 'Reach it through an adapter, so that what going out needs is decided in one place.',
  evaluate: ({ nodes, edges, isA, isTagged, raise }) => {
    // A job can be work inside the same program, a stand-in is a block of another diagram, and a group holds blocks.
    const isOutside = (node: (typeof nodes)[number]) => !isTagged(node, 'in-process') && !isA(node, 'job') && node.standIn !== true && !isGroup(node)
    return nodes
      .filter((node) => isA(node, 'component'))
      .flatMap((component) => {
        const reached = nodes.filter((node) => node.id !== component.id && isOutside(node) && edges.some((edge) => edge.from === component.id && edge.to === node.id))
        if (reached.length === 0) return []
        return raise([component], { why: `${component.name} goes out to ${listed(reached.map((node) => node.name))} itself. ${WHY}` })
      })
  },
}
