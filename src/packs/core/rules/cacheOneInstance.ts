import { joined } from './joined.ts'
import type { Rule } from '../../../rules/types.ts'

/** A cache in use that runs as one instance. */
export const cacheOneInstance: Rule = {
  id: 'core-cache-one-instance',
  severity: 'info',
  kind: 'advisory',
  question: 'What happens when this cache is lost?',
  why: 'One instance holds all of it. When it restarts or is moved, every entry goes at once, and the reads it was taking fall on the database until it is warm again.',
  suggestion: 'Run more than one instance, so that losing one takes only part of the cache, or be sure the database can take the reads of one that has just been emptied.',
  evaluate: (context) =>
    context.raise(
      // A CDN is in many places by what it is, so the question of one instance is not asked of it (spec 11).
      context.nodes.filter((node) => context.isA(node, 'cache') && !context.isA(node, 'cdn') && context.propsOf(node).instances === 1 && joined(context, node.id)),
    ),
}
