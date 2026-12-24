import { describe, expect, it } from 'vitest'
import { systemFromOutline } from '../../model/fromOutline.ts'
import { addBlock } from '../../model/ops.ts'
import type { Model } from '../../model/types.ts'
import { core } from './manifest.ts'
import { mergeFindings, runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { findingInputs, isDeploymentFinding, propertyAskedAbout, questionInputs } from './deployment.ts'

const OUTLINE = 'Client app\n  Orders API\n    Real-time stream\n    Billing API'

function buildOutline(): Model {
  const built = systemFromOutline(OUTLINE, [core])
  if (!built.ok) throw new Error(built.trouble)
  return built.model
}

describe('deployment assumptions and finding input provenance (#226)', () => {
  it('separates deployment assumptions from conceptual questions and never moves invariants', () => {
    const outlineModel = buildOutline()
    const findings = runRules(outlineModel, [core])

    const deployment = findings.filter(isDeploymentFinding)
    const conceptual = findings.filter((finding) => !isDeploymentFinding(finding))

    expect(deployment.map((finding) => [finding.ruleId, finding.targetId])).toEqual([
      ['core-single-instance-service', 'svc1'],
      ['core-single-instance-service', 'svc2'],
    ])
    expect(conceptual.some((finding) => finding.ruleId === 'core-no-timeout')).toBe(true)
    expect(conceptual.some((finding) => finding.ruleId === 'core-access-unsaid')).toBe(true)
    expect(conceptual.filter((finding) => finding.kind === 'invariant')).toHaveLength(4)
  })

  it('never classifies an invariant finding as a deployment assumption even if its rule ID matches', () => {
    expect(isDeploymentFinding({ ruleId: 'core-single-instance-service', kind: 'advisory' })).toBe(true)
    expect(isDeploymentFinding({ ruleId: 'core-single-instance-service', kind: 'invariant' })).toBe(false)
    expect(isDeploymentFinding({ ruleId: 'core-unconfirmed-evidence', kind: 'invariant' })).toBe(false)
  })

  it('distinguishes omitted outline counts from omitted canvas defaults and explicit 1', () => {
    const outlineModel = buildOutline()
    const outlineInputs = findingInputs({ ruleId: 'core-single-instance-service', targetId: 'svc1' }, outlineModel, [core])
    expect(outlineInputs).toEqual([
      {
        key: 'instances',
        label: 'Instances',
        value: 'not supplied — assumed default 1',
        source: 'default',
      },
    ])

    const canvasOmitted = model([node('lb', 'loadBalancer'), node('svc', 'service')], [edge('lb', 'svc')])
    expect(findingInputs({ ruleId: 'core-single-instance-service', targetId: 'svc' }, canvasOmitted, [core])).toEqual([
      {
        key: 'instances',
        label: 'Instances',
        value: '1 (default — not set on this block)',
        source: 'default',
      },
    ])

    const explicitOne = model([node('lb', 'loadBalancer'), node('svc', 'service', { instances: 1 })], [edge('lb', 'svc')])
    expect(findingInputs({ ruleId: 'core-single-instance-service', targetId: 'svc' }, explicitOne, [core])).toEqual([
      {
        key: 'instances',
        label: 'Instances',
        value: '1 (set explicitly)',
        source: 'explicit',
      },
    ])
  })

  it('reports inferred, generated, and confirmed evidence provenance', () => {
    const inferredModel = model(
      [
        node('lb', 'loadBalancer'),
        { ...node('svc', 'service', { instances: 1 }), evidence: { instances: { origin: 'inferred', tool: 'probe' } } },
        { ...node('db', 'database', { replicas: 1 }), evidence: { replicas: { origin: 'generated', tool: 'gen' } } },
        { ...node('cache', 'cache', { instances: 1 }), evidence: { instances: { origin: 'inferred', confirmedBy: 'dev', confirmedAt: '2026-12-23T00:00:00Z' } } },
      ],
      [edge('lb', 'svc'), edge('svc', 'db'), edge('svc', 'cache')],
    )

    expect(findingInputs({ ruleId: 'core-single-instance-service', targetId: 'svc' }, inferredModel, [core])).toEqual([
      { key: 'instances', label: 'Instances', value: '1 (inferred, unconfirmed)', source: 'inferred' },
    ])
    expect(findingInputs({ ruleId: 'core-db-no-replica', targetId: 'db' }, inferredModel, [core])).toEqual([
      { key: 'replicas', label: 'Replicas', value: '1 (generated, unconfirmed)', source: 'generated' },
    ])
    expect(findingInputs({ ruleId: 'core-cache-one-instance', targetId: 'cache' }, inferredModel, [core])).toEqual([
      { key: 'instances', label: 'Instances', value: '1 (confirmed)', source: 'confirmed' },
    ])
  })

  it('includes stateful context when stateless is false and removes finding once instances is 2', () => {
    const stateful = model([node('lb', 'loadBalancer'), node('svc', 'service', { instances: 1, stateless: false })], [edge('lb', 'svc')])
    expect(findingInputs({ ruleId: 'core-single-instance-service', targetId: 'svc' }, stateful, [core])).toEqual([
      { key: 'instances', label: 'Instances', value: '1 (set explicitly)', source: 'explicit' },
      { key: 'stateless', label: 'Stateless', value: 'no (set explicitly)', source: 'explicit' },
    ])

    const outlineModel = buildOutline()
    const scaled: Model = {
      ...outlineModel,
      nodes: outlineModel.nodes.map((one) => (one.id === 'svc1' ? { ...one, props: { ...one.props, instances: 2 } } : one)),
    }
    const deployment = runRules(scaled, [core]).filter(isDeploymentFinding)
    expect(deployment.map((finding) => finding.targetId)).toEqual(['svc2'])

    const grouped = mergeFindings(deployment)
    expect(questionInputs(grouped[0]!, scaled, [core], (id) => scaled.nodes.find((n) => n.id === id)?.name ?? id)).toEqual([
      {
        targetId: 'svc2',
        targetName: 'Billing API',
        inputs: [{ key: 'instances', label: 'Instances', value: 'not supplied — assumed default 1', source: 'default' }],
      },
    ])
  })

  it('uses neutral wording when addBlock writes pack defaults with unknown origin, alongside explicit service counts', () => {
    const added = addBlock(model([], []), 'database', { x: 0, y: 0 }, [core])
    const db = added.nodes[0]!
    expect(findingInputs({ ruleId: 'core-db-no-replica', targetId: db.id }, added, [core])).toEqual([
      {
        key: 'replicas',
        label: 'Replicas',
        value: '1 (matches pack default; origin unknown)',
        source: 'default',
      },
      {
        key: 'stateful',
        label: 'Cannot be made again',
        value: 'yes (matches pack default; origin unknown)',
        source: 'default',
      },
    ])
    expect(findingInputs({ ruleId: 'core-db-no-backup', targetId: db.id }, added, [core])).toEqual([
      {
        key: 'backups',
        label: 'Backups',
        value: 'no (matches pack default; origin unknown)',
        source: 'default',
      },
      {
        key: 'stateful',
        label: 'Cannot be made again',
        value: 'yes (matches pack default; origin unknown)',
        source: 'default',
      },
    ])

    const addedService = addBlock(model([], []), 'service', { x: 0, y: 0 }, [core])
    const svc = addedService.nodes[0]!
    const explicitServiceModel: Model = {
      ...addedService,
      nodes: addedService.nodes.map((one) => (one.id === svc.id ? { ...one, props: { instances: 1 } } : one)),
    }
    expect(findingInputs({ ruleId: 'core-single-instance-service', targetId: svc.id }, explicitServiceModel, [core])).toEqual([
      {
        key: 'instances',
        label: 'Instances',
        value: '1 (set explicitly)',
        source: 'explicit',
      },
    ])
  })

  it('includes queue consumers for availability-on-one-copy and compares omitted vs stored 1', () => {
    const omitted = model([node('q', 'queue', { availabilityTarget: 99.95 })], [])
    expect(findingInputs({ ruleId: 'core-availability-on-one-copy', targetId: 'q' }, omitted, [core])).toEqual([
      { key: 'availabilityTarget', label: 'Availability target (%)', value: '99.95 (set explicitly)', source: 'explicit' },
      { key: 'consumers', label: 'Consumers', value: '1 (default — not set on this block)', source: 'default' },
    ])

    const storedOne = model([node('q', 'queue', { availabilityTarget: 99.95, consumers: 1 })], [])
    expect(findingInputs({ ruleId: 'core-availability-on-one-copy', targetId: 'q' }, storedOne, [core])).toEqual([
      { key: 'availabilityTarget', label: 'Availability target (%)', value: '99.95 (set explicitly)', source: 'explicit' },
      { key: 'consumers', label: 'Consumers', value: '1 (matches pack default; origin unknown)', source: 'default' },
    ])
  })

  it('groups data-size-follows-rate as a deployment assumption and includes the writer requestsPerSecond', () => {
    const sizedWriter = model(
      [
        { ...node('svc', 'service', { requestsPerSecond: 1000 }), name: 'Orders API' },
        { ...node('db', 'database'), name: 'Orders DB' },
      ],
      [edge('svc', 'db', { interaction: 'writes' })],
    )
    const findings = runRules(sizedWriter, [core])
    const sizeFinding = findings.find((finding) => finding.ruleId === 'core-data-size-follows-rate')
    expect(sizeFinding).toBeDefined()
    expect(isDeploymentFinding(sizeFinding!)).toBe(true)
    expect(findingInputs(sizeFinding!, sizedWriter, [core])).toEqual([
      { key: 'dataSizeGb', label: 'Data size (GB)', value: 'not set', source: 'unset' },
      { key: 'requestsPerSecond:svc', label: 'Orders API · Requests per second', value: '1000 (set explicitly)', source: 'explicit' },
    ])
  })
})

describe('propertyAskedAbout', () => {
  const asked = (ruleId: string, propertyKey?: string) => propertyAskedAbout({ ruleId, propertyKey })

  it('returns the property the question is about, and not another it was worked out from', () => {
    expect(asked('core-single-instance-service')).toBe('instances')
    expect(asked('core-db-no-replica')).toBe('replicas')
    expect(asked('core-queue-no-dead-letter')).toBe('deadLetter')
    expect(asked('core-timeout-budget')).toBe('timeoutMs')
    expect(asked('core-retry-without-breaker')).toBe('circuitBreaker')
    expect(asked('core-retry-not-idempotent')).toBe('idempotent')
    expect(asked('core-rate-on-one-instance')).toBe('instances')
  })

  it('takes the property a finding names itself, and returns undefined where there is none', () => {
    expect(asked('core-unconfirmed-evidence', 'replicas')).toBe('replicas')
    expect(asked('core-call-loop')).toBeUndefined()
  })
})
