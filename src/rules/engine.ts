import { nothingTravels } from '../model/connections.ts'
import { isNote } from '../model/notes.ts'
import type { Model, ModelEdge, Props } from '../model/types.ts'
import { appliesToBlock, hasTag, isInsideAProgram, isKindOf } from '../packs/resolve.ts'
import { defaultsOfEdge, defaultsOfNode } from '../packs/properties.ts'
import type { PackManifest } from '../packs/types.ts'
import { test } from './conditions.ts'
import type { Condition } from './conditions.ts'
import { readableControl, type CheckControl } from './policyControl.ts'
import type { ConditionRule } from './types.ts'
import { findingKey, originalReason, originalSuggestion } from './types.ts'
import type { Finding, Rule, RuleContext, Severity, Target } from './types.ts'
import { isStandIn } from '../model/standIn.ts'

const SEVERITY_ORDER: readonly Severity[] = ['high', 'warn', 'info']

/** Most severe first. Findings of the same severity keep the order their rules raised them. */
function sortFindings(findings: readonly Finding[]): Finding[] {
  return findings.toSorted((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
}

/**
 * One question as the review draws it: what a rule asked with the same words, about each thing it asked of.
 * A rule that asks the same thing of four stores gives one question with four findings, not four questions.
 */
export type Question = Omit<Finding, 'targetId'> & { findings: Finding[] }

/**
 * What a question is known by, apart from what it is asked about: its rule, its pack, its strength and its words.
 * It is the same before and after one of the blocks it asks about is put aside, and two questions of one rule asked at
 * two strengths, or with two reasons, are known apart.
 */
export function questionKey(question: Question): string {
  // The key is saved in the diagram: dismissal notes and comment targets are pinned to it. It stays
  // as it was, without the classification, so those still find their question; a rule's own words
  // (`why`, `suggestion`) already keep an invariant and an advisory apart.
  return `${question.packId}:${question.ruleId}:${question.severity}:${question[originalReason] ?? question.why}:${question[originalSuggestion] ?? question.suggestion ?? ''}`
}

/** The control of a question as part of the name of its card: nothing where it has none, so a question of a policy without one keeps the name it had. */
const controlKey = (control: CheckControl | undefined): string => (control === undefined ? '' : `:${JSON.stringify(control)}`)

/**
 * The key a card is known by while it is on screen: the saved key, its kind, how the question came out, and
 * the words it says beyond the plain ones, and where it comes from. Everything the grouping distinguishes is
 * here, so two cards never share a name: each keeps its own place in the review, its own focus and its own
 * state while the list around it changes. Nothing saved carries it; comments and notes find their question by
 * `questionKey`.
 */
export function presentationKey(question: Question): string {
  return `${questionKey(question)}:${question.kind ?? 'advisory'}:${question.outcome ?? ''}:${question.why}${controlKey(question.control)}`
}

/**
 * Findings of one rule that read the same, kept together as one question: of one kind, with the same words
 * at the same strength, with the same advice, the same outcome, and a doubt that names the same things, so
 * a card says one thing about what it is and how it came out and what to confirm. A rule may ask at two
 * strengths, as the one about a timeout does, gently while the answer is open and firmly once it is
 * "none", and may ask one target a question a person has to answer and prove something of another: those
 * stay separate questions. The order of the findings is kept.
 */
export function mergeFindings(findings: readonly Finding[]): Question[] {
  const questions: Question[] = []
  for (const finding of findings) {
    const same = questions.find(
      (question) =>
        question.ruleId === finding.ruleId &&
        question.packId === finding.packId &&
        question.severity === finding.severity &&
        (question.kind ?? 'advisory') === (finding.kind ?? 'advisory') &&
        question.outcome === finding.outcome &&
        question.why === finding.why &&
        (question[originalReason] ?? question.why) === (finding[originalReason] ?? finding.why) &&
        question.suggestion === finding.suggestion &&
        question[originalSuggestion] === finding[originalSuggestion] &&
        // Where a question comes from is its rule's own, so the findings of one rule carry the same control. One that
        // carries another is not read as the same question: a card never says a control that is not its own.
        (question.control === finding.control || JSON.stringify(question.control) === JSON.stringify(finding.control)),
    )
    if (same) {
      same.findings.push(finding)
      continue
    }
    const { targetId: _target, ...words } = finding
    questions.push({ ...words, findings: [finding] })
  }
  return questions
}

/** Each pack's questions, in the order the packs are active, each about everything it is asked of. A pack with nothing to ask is left out. */
export function groupFindings(findings: readonly Finding[], packs: readonly PackManifest[]): [pack: PackManifest, questions: Question[]][] {
  return packs
    .map((pack): [PackManifest, Question[]] => [pack, mergeFindings(findings.filter((finding) => finding.packId === pack.id))])
    .filter(([, own]) => own.length > 0)
}

/**
 * The questions about one block or connection: what a badge on the canvas stands for. Each is the card the review
 * draws for it, cut down to that one thing, so it is known by the same key as its card. Most severe first.
 */
export function questionsAbout(findings: readonly Finding[], targetId: string): Question[] {
  return mergeFindings(findings.filter((finding) => finding.targetId === targetId))
}

/**
 * The lines no rule is asked about unless it says it asks about the inside of a program: one that nothing travels
 * along, and one inside one process, whose two blocks are of a pack for the inside of a program.
 */
function linesInsideAProgram(model: Model, packs: readonly PackManifest[]): Set<string> {
  const inProcess = new Set(model.nodes.filter((node) => isInsideAProgram(packs, node)).map((node) => node.id))
  return new Set(model.edges.filter((edge) => nothingTravels(edge) || (inProcess.has(edge.from) && inProcess.has(edge.to))).map((edge) => edge.id))
}

/**
 * Asks every rule of every pack about the model, leaving out findings that were dismissed
 * unless asked otherwise, and anything about the inside of a program or about a block that only
 * stands for one drawn in full in another diagram, unless the rule says it asks about that.
 * Pure: it reads the model and returns findings, and touches nothing else.
 */
export function runRules(
  model: Model,
  packs: readonly PackManifest[],
  { includeDismissed = false }: { includeDismissed?: boolean } = {},
): Finding[] {
  const dismissed = new Set(includeDismissed ? [] : model.dismissed)
  const scope = ruleScope(model, packs)
  const turnedOff = new Set(packs.flatMap((pack) => pack.turnsOff ?? []))
  const findings: Finding[] = []

  for (const pack of packs) {
    for (const rule of pack.rules ?? []) {
      if (!scope.isEnabled(rule)) continue
      // Read once per rule, and shared by each finding it raises, so they are known to carry the same control.
      const control = readableControl(rule.control)
      const raise: RuleContext['raise'] = (targets, as = {}) =>
        targets.map((target) => {
          const finding = toFinding(rule, pack.id, target)
          // Where a policy check comes from is the rule's own: a rule cannot ask with another.
          if (control) finding.control = control
          // What a rule asks with is its own, unless it says otherwise for these: gentle, while a decision is still open.
          if (as.severity !== undefined) finding.severity = as.severity
          if (as.why !== undefined) finding.why = as.why
          if (as.suggestion !== undefined) finding.suggestion = as.suggestion
          if (as.propertyKey !== undefined) finding.propertyKey = as.propertyKey
          if (as.kind !== undefined) finding.kind = as.kind
          // The kind is settled first — the rule's own, the one asked for, or none, which asks advisory
          // questions — and the outcome follows from it: an invariant is proven unless the rule says it
          // rests on an unconfirmed input, and an advisory has none, whatever was passed beside it.
          if (finding.kind === 'invariant') finding.outcome = as.outcome ?? 'violated'
          else delete finding.outcome
          return finding
        })
      const context: RuleContext = { ...scope.context, raise }
      // A rule written as code decides what it is worried about; one written as data is asked about
      // everything it applies to.
      const worried: Finding[] =
        'evaluate' in rule
          ? rule.evaluate(context).filter((finding) => scope.includesTarget(rule, finding.targetId))
          : raise(scope.targetsFor(rule).filter((target) => rule.when === undefined || test(rule.when, target, context)))
      for (const finding of worried) {
        if (dismissed.has(findingKey(finding))) continue
        // Decided by the finding and not by the rule, since one rule can both ask and prove.
        if (finding.kind !== 'invariant' && turnedOff.has(finding.ruleId)) continue
        findings.push(finding)
      }
    }
  }

  return sortFindings(findings)
}

/** Rule eligibility and the graph that conditions read, shared by findings and policy coverage. */
export function ruleScope(model: Model, packs: readonly PackManifest[]) {
  const context = sharedContext(model, packs)
  const enabled = new Set(model.enabledRules ?? [])
  const notAsked = linesInsideAProgram(model, packs)
  for (const node of model.nodes) {
    if (isStandIn(node)) notAsked.add(node.id)
  }
  const isEnabled = (rule: Rule) => !rule.defaultOff || enabled.has(rule.id)
  const includesTarget = (rule: Rule, targetId: string) => rule.inside === true || !notAsked.has(targetId)

  return {
    context,
    isEnabled,
    includesTarget,
    targetsFor: (rule: ConditionRule) => isEnabled(rule)
      ? ruleTargets(rule.appliesTo, packs, context).filter((target) => includesTarget(rule, target.id))
      : [],
  }
}

/**
 * Everything that is the same for every rule: the model, and how its properties are read. A note
 * is words beside the diagram, so the rules read neither it nor a connection drawn to it.
 */
function sharedContext(model: Model, packs: readonly PackManifest[]): Omit<RuleContext, 'raise'> {
  const nodes = model.nodes.filter((node) => !isNote(node))
  const noted = new Set(model.nodes.filter(isNote).map((node) => node.id))
  const edges = model.edges.filter((edge) => !noted.has(edge.from) && !noted.has(edge.to))
  const incoming = new Map<string, ModelEdge[]>()
  const outgoing = new Map<string, ModelEdge[]>()
  for (const edge of edges) {
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge])
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge])
  }

  return {
    model,
    nodes,
    edges,
    packs,
    propsOf: propsWithDefaults(packs),
    isA: (node, type) => isKindOf(packs, node.type, type),
    isTagged: (node, tag) => hasTag(packs, node, tag),
    incomingTo: (nodeId) => incoming.get(nodeId) ?? [],
    outgoingFrom: (nodeId) => outgoing.get(nodeId) ?? [],
  }
}

/**
 * The blocks and connections that `appliesTo` names and that match `when`.
 * A challenge asks what is drawn with this, without asking a rule at all.
 */
export function matchingTargets(model: Model, packs: readonly PackManifest[], appliesTo: readonly string[], when?: Condition): Target[] {
  const context = sharedContext(model, packs)
  return ruleTargets(appliesTo, packs, context).filter((target) => when === undefined || test(when, target, context))
}

/** The blocks and connections a data-written rule names. Blocks come first, then connections. */
function ruleTargets(appliesTo: readonly string[], packs: readonly PackManifest[], context: Pick<RuleContext, 'nodes' | 'edges'>): Target[] {
  const blocks = appliesTo.some((name) => name !== 'edge') ? context.nodes.filter((node) => appliesToBlock(packs, appliesTo, node)) : []
  return appliesTo.includes('edge') ? [...blocks, ...context.edges] : blocks
}

/**
 * How rules see properties: what is stored on the block or connection, with anything missing
 * filled in from its defaults. Where two packs give a default for the same thing, the later pack wins.
 */
function propsWithDefaults(packs: readonly PackManifest[]): (target: Target) => Props {
  const nodeDefaults = new Map<string, Props>()
  const edgeDefaults = defaultsOfEdge(packs)

  return (target) => {
    if ('from' in target) return { ...edgeDefaults, ...target.props }
    let defaults = nodeDefaults.get(target.type)
    if (!defaults) {
      defaults = defaultsOfNode(packs, target.type)
      nodeDefaults.set(target.type, defaults)
    }
    return { ...defaults, ...target.props }
  }
}

function toFinding(rule: Rule, packId: string, target: Target): Finding {
  const finding: Finding = {
    ruleId: rule.id,
    packId,
    severity: rule.severity,
    targetId: target.id,
    question: rule.question,
    why: rule.why,
  }
  if (rule.suggestion) finding.suggestion = rule.suggestion
  if (rule.ref) finding.ref = rule.ref
  // The outcome is not settled here: it follows from the kind a finding ends with, which `raise` decides.
  if (rule.kind !== undefined) finding.kind = rule.kind
  return finding
}
