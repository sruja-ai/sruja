import type { Condition } from './conditions.ts'
import type { Model, ModelEdge, ModelNode, Props } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { CheckControl } from './policyControl.ts'

export type Severity = 'info' | 'warn' | 'high'

/**
 * Whether a finding is a decidable invariant or an advisory question. An invariant is a fact about
 * the drawing that the rules can prove: the gate blocks on it. An advisory question is one a person
 * has to answer: it belongs in the review, but it never blocks a check on its own.
 */
export type FindingKind = 'invariant' | 'advisory'

/**
 * How an invariant came out. A `violated` invariant is proven by the recorded facts; an
 * `unverified` one depends on a value that was inferred or generated and not confirmed, so the
 * review cannot decide it. Both block a check.
 */
export type FindingOutcome = 'violated' | 'unverified'

/** Retain the wording used by saved answers without exporting it in JSON reports. */
export const originalReason = Symbol('originalReason')
export const originalSuggestion = Symbol('originalSuggestion')

/** Holds the worst case behind a retry amplification finding, for comparing versions without exporting it in JSON reports. */
export const retryBound = Symbol('retryBound')

/** The blocks a path has passed through, latest first, starting at the first one that retries. */
export type RetryRoute = { blockId: string; before: RetryRoute | null }

/** For a finding of a bound decision: the decision, the database it guards, the one service it permits and the caller that reached the database, by stable id. */
export type DecisionBindingRef = { decisionId: string; databaseId: string; serviceId: string; callerId: string }

/** The most calls one request can cause at the end of a path. `unconfirmed` is true when that rests on a value nobody confirmed. */
export type RetryBound = { calls: number; unconfirmed: boolean; route: RetryRoute }

/** A review question raised by a rule, about one block or one connection. */
export type Finding = {
  ruleId: string
  packId: string
  severity: Severity
  /** The id of the node or edge the question is about. */
  targetId: string
  /** The question to ask at the design review. */
  question: string
  /** One or two sentences on why it matters. */
  why: string
  [originalReason]?: string
  [originalSuggestion]?: string
  [retryBound]?: RetryBound
  /** A change that would make the rule stop asking. */
  suggestion?: string
  /** Where the rule comes from, for orientation only. */
  ref?: string
  /** Where a policy check comes from, whom it belongs to and what would answer it, as it can be read. For orientation only: no question stands or falls by it. */
  control?: CheckControl
  /** The stable ids of a bound decision this finding speaks for (#1124), so two decisions about one connection stay apart. */
  decisionBinding?: DecisionBindingRef
  /** Whether what it asks is decidable or advisory. Every core rule declares it; a rule of another pack left without one asks advisory questions. */
  kind?: FindingKind
  /** For an invariant: whether it is proven or waits on unconfirmed evidence. Left out for an advisory. */
  outcome?: FindingOutcome
  /**
   * The property this finding is about, when it is about one part of a block or connection rather
   * than the whole. Kept so two findings on one target stay apart when they are compared.
   */
  propertyKey?: string
}

export type Target = ModelNode | ModelEdge

/** Everything a rule is allowed to read: the model, and a few conveniences over it. */
export type RuleContext = {
  model: Model
  nodes: ModelNode[]
  edges: ModelEdge[]
  /** The packs that are on, for a rule that asks what kind of drawing a block belongs to. */
  packs: readonly PackManifest[]
  /** The properties of a block or connection, with anything missing filled in from its defaults. */
  propsOf: (target: Target) => Props
  /** True when the block is of that type, or a special kind of it: a pack block that extends it. */
  isA: (node: ModelNode, type: string) => boolean
  /** True when the block does what a tag says, such as "stores-data": its own tag, or one of the block it extends. */
  isTagged: (node: ModelNode, tag: string) => boolean
  /** The connections arriving at a block. */
  incomingTo: (nodeId: string) => ModelEdge[]
  /** The connections leaving a block. */
  outgoingFrom: (nodeId: string) => ModelEdge[]
  /**
   * Turn the blocks or connections a rule is worried about into its findings. A rule written as
   * code can ask some of them with another strength, or with other words to explain and advise,
   * than its own: the same question, asked gently while a decision is still open. The question
   * itself stays, so a question put aside stays put aside.
   */
  raise: (targets: readonly Target[], as?: Partial<Pick<Finding, 'severity' | 'why' | 'suggestion' | 'kind' | 'outcome' | 'propertyKey'>>) => Finding[]
}

type RuleBase = {
  /** Unique across every active pack. */
  id: string
  severity: Severity
  question: string
  why: string
  suggestion?: string
  /** Where the rule comes from, for orientation only. A rule is complete without one. */
  ref?: string
  /** Where a policy check comes from, whom it belongs to and what would answer it. Only a policy writes one, and its findings carry it as it can be read. */
  control?: CheckControl
  /**
   * Whether what it asks is a decidable invariant or an advisory question, when it may raise both.
   * A rule left without one asks advisory questions; a rule that can prove something raises those
   * findings as invariants, and says which ones with `raise`.
   */
  kind?: FindingKind
  /**
   * Asks about the inside of a program, which no other rule is asked about: a line that depends on something or
   * implements it, a line inside one process, and a block that only stands in for one drawn in full elsewhere.
   */
  inside?: true
  /** Off by default; only runs when switched on in `model.enabledRules` via the Packs menu (spec 19, N.5). */
  defaultOff?: true
}

/** A rule written as code, for logic a condition cannot express. It lives in the pack's folder. */
type FunctionRule = RuleBase & { evaluate: (context: RuleContext) => Finding[] }

/**
 * A rule written as data. It asks its question about every block or connection that `appliesTo`
 * names and that matches `when`. `appliesTo` lists block types, tags written "#stores-data",
 * "node" for every block, or "edge" for every connection.
 */
export type ConditionRule = RuleBase & { appliesTo: readonly string[]; when?: Condition }

export type Rule = FunctionRule | ConditionRule

/** The key a finding is dismissed under. */
export function findingKey(finding: Pick<Finding, 'ruleId' | 'targetId'>): string {
  return `${finding.ruleId}:${finding.targetId}`
}

/** The in-memory lookup key mapping a finding to its answer card, keeping two bound decisions on one connection apart. */
export function findingCardKey(finding: Pick<Finding, 'ruleId' | 'targetId' | 'decisionBinding'>): string {
  return JSON.stringify([finding.ruleId, finding.targetId, finding.decisionBinding?.decisionId ?? null])
}
