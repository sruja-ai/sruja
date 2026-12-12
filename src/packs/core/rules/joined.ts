import type { RuleContext } from '../../../rules/types.ts'

/**
 * Whether a line comes to a block or leaves it. A block on its own has just been placed, or has been forgotten: the
 * questions about a cache or a job wait until something depends on it.
 */
export function joined(context: Pick<RuleContext, 'incomingTo' | 'outgoingFrom'>, id: string): boolean {
  return context.incomingTo(id).length > 0 || context.outgoingFrom(id).length > 0
}
