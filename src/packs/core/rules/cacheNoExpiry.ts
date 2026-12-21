import { joined } from './joined.ts'
import type { Rule } from '../../../rules/types.ts'

/** A cache in use whose entries never expire. */
export const cacheNoExpiry: Rule = {
  id: 'core-cache-no-expiry',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens when the data behind this cache changes?',
  why: 'Entries never expire, so each one is served until something removes it. A change written to the database behind it is not seen by anyone reading through the cache.',
  suggestion: 'Give entries a time to live, or clear what a write changes at the moment it is written.',
  evaluate: (context) =>
    context.raise(
      context.nodes.filter((node) => context.isA(node, 'cache') && context.propsOf(node).ttlSeconds == null && joined(context, node.id)),
    ),
}
