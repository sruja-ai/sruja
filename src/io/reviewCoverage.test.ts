import { expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { createRegistry, packsFor } from '../packs/registry.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { model, node } from '../testing/fixtures.ts'
import { compareDesigns, summarizeChanges, diffDesigns } from './compare.ts'
import { changedPolicyIds } from './reviewCoverage.ts'
import { deltaSince, structuralSnapshot } from './reviewDelta.ts'

const registry = createRegistry([])
const check = { id: 'owner', appliesTo: ['database'], severity: 'warn' as const, question: 'Who owns recovery?', why: 'Route incidents.', when: { prop: 'owner', isEmpty: true } }
const policy: Policy = { schemaVersion: 1, id: 'risk', name: 'Recovery', version: '1', description: '', maintainer: 'Risk', rules: [check] }
const base: Model = { ...model([node('db', 'database')]), policies: [policy] }
const compare = (next: Model, before = base) => compareDesigns(before, next, packsFor(before, registry), packsFor(next, registry))
const owner = 'risk/owner'

it('distinguishes removed and narrowed policies from fixing the drawing', () => {
  for (const next of [
    { ...base, policies: [] },
    { ...base, policies: [{ ...policy, rules: [{ ...check, appliesTo: ['service'] }] }] },
    { ...base, policies: [{ ...policy, rules: [{ ...check, when: { prop: 'owner', eq: 'unknown' } }] }] },
  ]) {
    const diff = compare(next)
    expect(diff.withdrawn?.map(q => q.ruleId)).toContain(owner)
    expect(diff.settled.map(q => q.ruleId)).not.toContain(owner)
    expect(summarizeChanges(diffDesigns(base, next), diff, id => id).join(' ')).toContain('risk/owner')
    expect(deltaSince(structuralSnapshot(base), next, packsFor(next, registry)).questions.resolved).not.toContain(check.question)
  }
  const repaired = { ...base, nodes: [node('db', 'database', { owner: 'SRE' })] }
  expect(compare(repaired).settled.map(q => q.ruleId)).toContain(owner)
  expect(compare(repaired).withdrawn).toBeUndefined()
  expect(changedPolicyIds(base, repaired)).toEqual([])
})

it('separates one dismissed target from the remaining open targets', () => {
  const both = { ...base, nodes: [...base.nodes, node('other', 'database')] }
  const diff = compare({ ...both, dismissed: [owner + ':db'] }, both)
  expect(diff.withdrawn?.flatMap(q => q.findings.map(f => f.targetId))).toEqual(['db'])
  expect(diff.kept.find(q => q.ruleId === owner)?.findings.map(f => f.targetId)).toEqual(['other'])
  expect(diff.settled).toEqual([])
})

it('recognizes disabled advisory rules and leaves unrelated checks alone', () => {
  const diff = compare({ ...base, policies: [{ ...policy, turnsOff: ['core-db-no-backup'] }] })
  expect(diff.withdrawn?.map(q => q.ruleId)).toContain('core-db-no-backup')
  expect(diff.kept.map(q => q.ruleId)).toContain(owner)
  expect(compare(base).withdrawn).toBeUndefined()
  expect(compare(base).policies).toBeUndefined()
})

it('keeps a check open when the severity or explanation changes', () => {
  const next = { ...base, policies: [{ ...policy, rules: [{ ...check, severity: 'high' as const, why: 'Escalate incidents.' }] }] }
  expect(compare(next).settled).toEqual([])
  expect(compare(next).kept.map(q => q.ruleId)).toContain(owner)
  expect(deltaSince(structuralSnapshot(base), next, packsFor(next, registry)).questions.resolved).not.toContain(check.question)
})
