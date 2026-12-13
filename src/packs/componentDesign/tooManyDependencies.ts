import type { ModelEdge, ModelNode } from '../../model/types.ts'
import type { Rule } from '../../rules/types.ts'
import { isADependency, listed } from './inside.ts'

/** The most things one component may depend on. Seven is a number structured design has long used for what one part should deal with directly. */
const MOST = 7

/** What a component depends on by the lines of its own, each thing once, in the order the diagram lists them. */
function thingsDependedOn(component: ModelNode, nodes: readonly ModelNode[], edges: readonly ModelEdge[]): ModelNode[] {
  return nodes.filter((node) => node.id !== component.id && edges.some((edge) => edge.from === component.id && edge.to === node.id && isADependency(edge)))
}

/** A component that depends on more things than one part should deal with directly. It knows about each of them, so a change in any can reach it, and it cannot be understood without them all. */
export const tooManyDependencies: Rule = {
  id: 'cd-too-many-dependencies',
  severity: 'warn',
  inside: true,
  question: 'What takes some of these off this component?',
  why: 'This component depends on more than seven things.',
  suggestion: 'Move what a few of these are for into a part of its own, and let this one depend on that part, so that it depends on seven things at most.',
  evaluate: ({ nodes, edges, isA, raise }) =>
    nodes
      .filter((node) => isA(node, 'component'))
      .flatMap((component) => {
        const things = thingsDependedOn(component, nodes, edges)
        if (things.length <= MOST) return []
        return raise([component], {
          why: `${component.name} depends on ${things.length} things: ${listed(things.map((thing) => thing.name))}. Each is one it has to know about: a change in any of them can reach it, and it cannot be understood or tested without them all.`,
        })
      }),
}
