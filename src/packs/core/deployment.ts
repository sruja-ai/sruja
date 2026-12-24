import { sameValue } from '../../io/compare.ts'
import { aboutValueOf, resolveAbout, safeHref } from '../../model/about.ts'
import { interactionOf } from '../../model/connections.ts'
import { isConfirmed, needsConfirmation } from '../../model/evidence.ts'
import { isFromOutline, isServiceSetting } from '../../model/serviceSettings.ts'
import type { Model, ModelEdge, ModelNode, Props } from '../../model/types.ts'
import { defaultsOfEdge, defaultsOfNode, fieldsOfEdge, fieldsOfNode } from '../properties.ts'
import type { PackManifest, PropField } from '../types.ts'
import type { Question } from '../../rules/engine.ts'
import type { Finding } from '../../rules/types.ts'

/**
 * Core rules that ask about runtime deployment, scaling, replication, backups, or operations
 * readiness rather than the conceptual structure of the system. In Conceptual review these are
 * grouped separately so their unresolved count and details stay reachable without crowding design
 * questions.
 */
export const DEPLOYMENT_RULES: ReadonlySet<string> = new Set([
  'core-single-instance-service',
  'core-load-balancer-one-instance',
  'core-stateful-service',
  'core-region-standby',
  'core-region-data-lost',
  'core-db-no-replica',
  'core-db-no-backup',
  'core-file-store-one-copy',
  'core-cache-one-instance',
  'core-queue-single-consumer',
  'core-rate-on-one-instance',
  'core-availability-on-one-copy',
  'core-data-size-follows-rate',
  'core-job-unwatched',
  'core-no-owner',
  'core-no-runbook',
  'core-no-dashboard',
])

/** Where the value that prompted a finding came from. */
export type FindingInputSource = 'default' | 'explicit' | 'inferred' | 'generated' | 'confirmed' | 'unset'

/** One input property or metadata field that prompted a finding, with its provenance stated plainly. */
export type FindingInput = {
  key: string
  label: string
  value: string
  source: FindingInputSource
}

/** The triggering inputs for one target of a review question. */
export type TargetInputs = {
  targetId: string
  targetName: string
  inputs: FindingInput[]
}

const RULE_INPUT_KEYS: Readonly<Record<string, readonly string[]>> = {
  'core-single-instance-service': ['instances', 'stateless'],
  'core-load-balancer-one-instance': ['instances'],
  'core-stateful-service': ['stateless', 'instances'],
  'core-db-no-replica': ['replicas', 'stateful'],
  'core-db-no-backup': ['backups', 'stateful'],
  'core-file-store-one-copy': ['copies', 'rebuildable'],
  'core-cache-one-instance': ['instances'],
  'core-cache-no-expiry': ['ttlSeconds'],
  'core-queue-single-consumer': ['consumers'],
  'core-queue-no-dead-letter': ['deadLetter'],
  'core-rate-on-one-instance': ['requestsPerSecond', 'instances', 'autoscaling'],
  'core-availability-on-one-copy': ['availabilityTarget', 'instances', 'replicas', 'copies', 'consumers'],
  'core-job-not-restartable': ['restartable'],
  'core-job-unwatched': ['watched'],
  'core-access-unsaid': ['access'],
  'core-internal-reached-from-outside': ['access'],
  'core-open-store': ['access'],
  'core-tenancy-unsaid': ['tenancy'],
  'core-multi-tenant-shared': ['tenancy'],
  'core-data-size-follows-rate': ['dataSizeGb'],
  'core-no-timeout': ['timeoutMs'],
  'core-stream-stalls': ['timeoutMs'],
  'core-retry-without-breaker': ['retries', 'circuitBreaker'],
  'core-retry-not-idempotent': ['retries', 'idempotent'],
  'core-no-owner': ['owner'],
  'core-no-runbook': ['runbook'],
  'core-no-dashboard': ['dashboard'],
}

/** The property a question is about, for each rule where that is not the first of its inputs, or its inputs are not listed. */
const ASKED_PROPERTY: Readonly<Record<string, string>> = {
  'core-timeout-budget': 'timeoutMs',
  'core-retry-amplification': 'retries',
  'core-retry-without-breaker': 'circuitBreaker',
  'core-retry-not-idempotent': 'idempotent',
  'core-rate-on-one-instance': 'instances',
}

const METADATA_LABELS: Readonly<Record<'owner' | 'runbook' | 'dashboard', string>> = {
  owner: 'Owner',
  runbook: 'Runbook',
  dashboard: 'Dashboard',
}

/**
 * Returns true when a finding is an advisory deployment assumption rather than a conceptual design
 * question or a CI-blocking invariant. Invariants are never moved out of the primary review list.
 */
export function isDeploymentFinding(finding: Pick<Finding, 'ruleId' | 'kind'>): boolean {
  return finding.kind !== 'invariant' && DEPLOYMENT_RULES.has(finding.ruleId)
}

/** Returns the key of the property or ownership field a finding asks about, or undefined when it asks about no single one. */
export function propertyAskedAbout(finding: Pick<Finding, 'ruleId' | 'propertyKey'>): string | undefined {
  return finding.propertyKey ?? ASKED_PROPERTY[finding.ruleId] ?? RULE_INPUT_KEYS[finding.ruleId]?.[0]
}

/**
 * Explains which inputs prompted a finding and whether each value was omitted (using a pack
 * default), set explicitly, inferred/generated, or confirmed. Returns an empty array when the
 * rule has no mapped inputs or the target is missing from the model.
 */
export function findingInputs(finding: Pick<Finding, 'ruleId' | 'targetId'>, model: Model, packs: readonly PackManifest[]): FindingInput[] {
  const keys = RULE_INPUT_KEYS[finding.ruleId]
  if (!keys) return []
  const node = model.nodes.find((one) => one.id === finding.targetId)
  if (node) return nodeInputs(finding.ruleId, node, model, packs, keys)
  const edge = model.edges.find((one) => one.id === finding.targetId)
  if (edge) return edgeInputs(edge, packs, keys)
  return []
}

/** Explains the triggering inputs for each target of a grouped review question that has mapped inputs. */
export function questionInputs(question: Question, model: Model, packs: readonly PackManifest[], nameOf: (id: string) => string): TargetInputs[] {
  return question.findings
    .map((finding) => ({
      targetId: finding.targetId,
      targetName: nameOf(finding.targetId),
      inputs: findingInputs(finding, model, packs),
    }))
    .filter((entry) => entry.inputs.length > 0)
}

function nodeInputs(ruleId: string, node: ModelNode, model: Model, packs: readonly PackManifest[], keys: readonly string[]): FindingInput[] {
  const fields = new Map(fieldsOfNode(packs, node.type).map((field) => [field.key, field]))
  const defaults = defaultsOfNode(packs, node.type)
  const inputs: FindingInput[] = []

  for (const key of keys) {
    if (key === 'owner' || key === 'runbook' || key === 'dashboard') {
      const value = aboutValueOf(resolveAbout(model.nodes, model.about, node.id), key)
      if (value === undefined) {
        inputs.push({ key, label: METADATA_LABELS[key], value: 'not set', source: 'unset' })
      } else if ((key === 'runbook' || key === 'dashboard') && safeHref(value) === null) {
        inputs.push({ key, label: METADATA_LABELS[key], value: `${value} (not a valid http(s) link)`, source: 'explicit' })
      } else {
        inputs.push({ key, label: METADATA_LABELS[key], value: `${value} (set explicitly)`, source: 'explicit' })
      }
      continue
    }
    const field = fields.get(key)
    if (!field) continue
    if (!shouldIncludeContextKey(ruleId, key, node.props, defaults)) continue
    const serviceSetting = isServiceSetting(packs, node.type, key)
    inputs.push(describeProp(field, node.props, defaults, node.evidence, 'block', serviceSetting, isFromOutline(node.evidence) && serviceSetting))
  }
  if (ruleId === 'core-data-size-follows-rate') {
    const writing = new Set(['writes', 'read-write'])
    for (const edge of model.edges) {
      if (edge.to !== node.id || !writing.has(interactionOf(edge))) continue
      const writer = model.nodes.find((one) => one.id === edge.from)
      if (!writer) continue
      const writerFields = new Map(fieldsOfNode(packs, writer.type).map((field) => [field.key, field]))
      const writerDefaults = defaultsOfNode(packs, writer.type)
      const rateField = writerFields.get('requestsPerSecond')
      if (!rateField) continue
      const effectiveRate = writer.props.requestsPerSecond !== undefined ? writer.props.requestsPerSecond : writerDefaults.requestsPerSecond
      if (effectiveRate == null) continue
      const described = describeProp(rateField, writer.props, writerDefaults, writer.evidence, 'block', false, false)
      inputs.push({
        key: `requestsPerSecond:${writer.id}`,
        label: `${writer.name} · ${described.label}`,
        value: described.value,
        source: described.source,
      })
    }
  }
  return inputs
}

function edgeInputs(edge: ModelEdge, packs: readonly PackManifest[], keys: readonly string[]): FindingInput[] {
  const fields = new Map(fieldsOfEdge(packs).map((field) => [field.key, field]))
  const defaults = defaultsOfEdge(packs)
  const inputs: FindingInput[] = []
  for (const key of keys) {
    const field = fields.get(key)
    if (!field) continue
    inputs.push(describeProp(field, edge.props, defaults, edge.evidence, 'connection', false, false))
  }
  return inputs
}

/** Keeps secondary context fields (like `stateless` on single-instance checks) shown only when relevant. */
function shouldIncludeContextKey(ruleId: string, key: string, props: Props, defaults: Props): boolean {
  if (ruleId === 'core-single-instance-service' && key === 'stateless') {
    return (props.stateless ?? defaults.stateless) === false
  }
  if (ruleId === 'core-rate-on-one-instance' && key === 'autoscaling') {
    return props.autoscaling !== undefined || defaults.autoscaling === true
  }
  if ((ruleId === 'core-db-no-replica' || ruleId === 'core-db-no-backup') && key === 'stateful') {
    return props.stateful !== undefined || defaults.stateful === false
  }
  if (ruleId === 'core-file-store-one-copy' && key === 'rebuildable') {
    return props.rebuildable !== undefined || defaults.rebuildable === true
  }
  return true
}

function describeProp(
  field: PropField,
  props: Props,
  defaults: Props,
  evidence: ModelNode['evidence'] | ModelEdge['evidence'],
  kind: 'block' | 'connection',
  serviceSetting: boolean,
  fromOutlineServiceSetting: boolean,
): FindingInput {
  const stored = props[field.key]
  const fallback = defaults[field.key]
  const entry = evidence?.[field.key]
  const effective = stored !== undefined ? stored : fallback
  const formatted = formatPropValue(effective, field)

  if (entry && needsConfirmation(entry)) {
    const origin = entry.origin === 'generated' ? 'generated' : 'inferred'
    return { key: field.key, label: field.label, value: `${formatted} (${origin}, unconfirmed)`, source: origin }
  }
  if (isConfirmed(entry)) {
    return { key: field.key, label: field.label, value: `${formatted} (confirmed)`, source: 'confirmed' }
  }
  if (stored !== undefined) {
    if (stored === null || stored === '') {
      return { key: field.key, label: field.label, value: 'not set', source: 'unset' }
    }
    if (!serviceSetting && fallback !== undefined && sameValue(stored, fallback)) {
      return { key: field.key, label: field.label, value: `${formatted} (matches pack default; origin unknown)`, source: 'default' }
    }
    return { key: field.key, label: field.label, value: `${formatted} (set explicitly)`, source: 'explicit' }
  }
  if (fallback === undefined || fallback === null || fallback === '') {
    return { key: field.key, label: field.label, value: 'not set', source: 'unset' }
  }
  if (fromOutlineServiceSetting) {
    return { key: field.key, label: field.label, value: `not supplied — assumed default ${formatted}`, source: 'default' }
  }
  return { key: field.key, label: field.label, value: `${formatted} (default — not set on this ${kind})`, source: 'default' }
}

function formatPropValue(value: Props[string] | undefined, field: PropField): string {
  if (value === undefined || value === null || value === '') return 'not set'
  if (field.type === 'boolean') return value ? 'yes' : 'no'
  if (field.type === 'enum') {
    return field.options.find((option) => option.value === String(value))?.label ?? String(value)
  }
  return String(value)
}
