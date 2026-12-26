import type { JsonValue } from '../model/types.ts'
import type { RuleContext, Target } from './types.ts'

/**
 * A test on a block or a connection, written as data. Packs use it for simple rules; a rule that
 * needs more is written as a TypeScript function.
 *
 * - A comparison looks at one property: `{ prop: 'encryptedAtRest', eq: false }`. Several
 *   comparisons in the same object all have to hold.
 * - `all`, `any` and `not` combine conditions.
 * - On a block, `hasIncoming` and `hasOutgoing` ask about its connections: `true` for any of
 *   them, or a condition that the connection has to match.
 * - On a connection, `from` and `to` test the block at that end.
 */
export type Condition = Comparison | { all: readonly Condition[] } | { any: readonly Condition[] } | { not: Condition }

type Comparison = {
  /** The property the comparisons look at. Left out when the condition only asks about connections. */
  prop?: string
  eq?: JsonValue
  ne?: JsonValue
  in?: readonly JsonValue[]
  gt?: number
  gte?: number
  lt?: number
  lte?: number
  /** Holds when the property is set: present, and neither null nor blank text. */
  isSet?: boolean
  /** Holds when the property is an empty list or blank text, or is not there at all. */
  isEmpty?: boolean
  /** Holds when the property is a list containing at least one of these. */
  includesAny?: readonly JsonValue[]
  hasIncoming?: true | Condition
  hasOutgoing?: true | Condition
  from?: Condition
  to?: Condition
}

const COMPARISONS = ['eq', 'ne', 'in', 'gt', 'gte', 'lt', 'lte', 'isSet', 'isEmpty', 'includesAny', 'hasIncoming', 'hasOutgoing', 'from', 'to'] as const

/** Every key a comparison may have, so a pack's manifest can be checked against it. */
export const CONDITION_KEYS: readonly string[] = ['prop', ...COMPARISONS]

type ConditionGraph = Pick<RuleContext, 'nodes' | 'incomingTo' | 'outgoingFrom'>
type ConditionContext = ConditionGraph & Pick<RuleContext, 'propsOf'>

/** True when the block or connection matches the condition. Reads nothing outside `context`. */
export function test(condition: Condition, target: Target, context: ConditionContext): boolean {
  if ('all' in condition) return condition.all.every((part) => test(part, target, context))
  if ('any' in condition) return condition.any.some((part) => test(part, target, context))
  if ('not' in condition) return !test(condition.not, target, context)

  const value = condition.prop === undefined ? undefined : context.propsOf(target)[condition.prop]
  return [
    given(condition.eq, (expected) => equal(value, expected)),
    given(condition.ne, (expected) => !equal(value, expected)),
    given(condition.in, (allowed) => allowed.some((item) => equal(value, item))),
    given(condition.gt, (bound) => typeof value === 'number' && value > bound),
    given(condition.gte, (bound) => typeof value === 'number' && value >= bound),
    given(condition.lt, (bound) => typeof value === 'number' && value < bound),
    given(condition.lte, (bound) => typeof value === 'number' && value <= bound),
    given(condition.isSet, (wanted) => wanted === isSet(value)),
    given(condition.isEmpty, (wanted) => wanted === isEmpty(value)),
    given(condition.includesAny, (items) => includesAny(value, items)),
    given(condition.hasIncoming, (filter) => matchesLink(context.incomingTo(target.id), filter, context)),
    given(condition.hasOutgoing, (filter) => matchesLink(context.outgoingFrom(target.id), filter, context)),
    given(condition.from, (wanted) => matchesEnd('from', target, wanted, context)),
    given(condition.to, (wanted) => matchesEnd('to', target, wanted, context)),
  ].every(Boolean)
}

type MissingProperty = { target: Target; property: string }

/** Checks recorded properties across all roots, including branches that do not affect the match. */
export function* missingProperties(condition: Condition, targets: readonly Target[], context: ConditionGraph): Generator<MissingProperty> {
  const visited = new WeakMap<Condition, WeakSet<Target>>()
  for (const target of targets) yield* visitProperties(condition, target, context, visited)
}

function* visitProperties(condition: Condition, target: Target, context: ConditionGraph, visited: WeakMap<Condition, WeakSet<Target>>): Generator<MissingProperty> {
  let targets = visited.get(condition)
  if (targets === undefined) {
    targets = new WeakSet<Target>()
    visited.set(condition, targets)
  }
  if (targets.has(target)) return
  targets.add(target)

  if ('all' in condition || 'any' in condition) {
    for (const part of 'all' in condition ? condition.all : condition.any) yield* visitProperties(part, target, context, visited)
    return
  }
  if ('not' in condition) {
    yield* visitProperties(condition.not, target, context, visited)
    return
  }

  const { prop, hasIncoming, hasOutgoing } = condition
  if (prop !== undefined && (!Object.hasOwn(target.props, prop) || !isSet(target.props[prop]))) {
    yield { target, property: prop }
  }
  if (hasIncoming && hasIncoming !== true) {
    for (const edge of context.incomingTo(target.id)) yield* visitProperties(hasIncoming, edge, context, visited)
  }
  if (hasOutgoing && hasOutgoing !== true) {
    for (const edge of context.outgoingFrom(target.id)) yield* visitProperties(hasOutgoing, edge, context, visited)
  }
  for (const end of ['from', 'to'] as const) {
    const part = condition[end]
    if (part === undefined) continue
    const block = blockAtEnd(end, target, context)
    if (block !== undefined) yield* visitProperties(part, block, context, visited)
  }
}

/** A comparison that was left out holds. One that is given is put to the test. */
function given<T>(expected: T | undefined, holds: (expected: T) => boolean): boolean {
  return expected === undefined || holds(expected)
}

function equal(value: JsonValue | undefined, expected: JsonValue | undefined): boolean {
  return value === expected
}

function isSet(value: JsonValue | undefined): boolean {
  return value !== undefined && value !== null && (typeof value !== 'string' || value.trim() !== '')
}

function isEmpty(value: JsonValue | undefined): boolean {
  return !isSet(value) || (Array.isArray(value) && value.length === 0)
}

function includesAny(value: JsonValue | undefined, expected: readonly JsonValue[]): boolean {
  return Array.isArray(value) && expected.some((item) => value.includes(item))
}

function matchesLink(links: readonly Target[], filter: true | Condition, context: ConditionContext): boolean {
  return links.some((link) => filter === true || test(filter, link, context))
}

/** `from` and `to` on a connection: the block at that end has to match. */
function matchesEnd(end: 'from' | 'to', link: Target, condition: Condition, context: ConditionContext): boolean {
  const block = blockAtEnd(end, link, context)
  return block !== undefined && test(condition, block, context)
}

function blockAtEnd(end: 'from' | 'to', link: Target, context: ConditionGraph) {
  if ('from' in link) return context.nodes.find((node) => node.id === link[end])
}
