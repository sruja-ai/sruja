import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { createRegistry, packsFor } from '../packs/registry.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { model, node } from '../testing/fixtures.ts'
import { changeSummaryOf } from './changeSummary.ts'
import { deltaCountOf, deltaSince, readSnapshot, structuralSnapshot } from './reviewDelta.ts'

const registry = createRegistry([])
const drawing = model([node('db', 'database')])
const owner = 'Who runs this store?'

const policy = (patch: Partial<Policy> = {}): Policy => ({
  schemaVersion: 1,
  id: 'acme',
  name: 'Acme rules',
  version: '1.0.0',
  maintainer: 'Platform team',
  description: 'What our team asks.',
  rules: [{ id: 'owner', severity: 'warn', appliesTo: ['database'], question: owner, why: 'Someone has to be called.' }],
  ...patch,
})
const using = (...policies: Policy[]) => ({ ...drawing, policies })
const since = (before: typeof drawing, after: typeof drawing) => deltaSince(structuralSnapshot(before), after, [core, ...packsFor(after, registry)])
const long = (length: number) => 'x'.repeat(length)

describe('the policies of a review baseline', () => {
  it('compares the questions of a policy that was applied, removed or edited', () => {
    expect(since(drawing, using(policy())).questions).toEqual({ new: [owner], resolved: [] })
    expect(since(using(policy()), drawing).questions).toEqual({ new: [], resolved: [owner] })
    expect(deltaCountOf(since(using(policy()), using(policy())))).toBe(0)

    const second = { ...policy().rules[0]!, id: 'region', question: 'Which region holds this store?' }
    const edited = since(using(policy()), using(policy({ rules: [...policy().rules, second] })))
    expect(edited.questions).toEqual({ new: [second.question], resolved: [] })
    expect(edited.ruleChanges).toEqual(['policy Acme rules 1.0.0 changed under the same version'])
  })

  it('notices an edit to words the baseline does not keep', () => {
    const delta = since(using(policy()), using(policy({ description: 'Other words.' })))
    expect(delta).toMatchObject({ questions: { new: [], resolved: [] }, ruleChanges: ['policy Acme rules 1.0.0 changed under the same version'] })
  })

  it('does not call a question answered that was never asked', () => {
    const asked = policy().rules[0]!
    const never = using(policy({ rules: [{ ...asked, defaultOff: true }, { ...asked, id: 'inside', inside: true, appliesTo: ['edge'] }] }))
    expect(since(never, drawing).questions).toEqual({ new: [], resolved: [] })
  })

  it('stays small however long the policies are, and still tells whether they changed', () => {
    const wordy = using(policy({ description: long(90_000) }), policy({ id: 'b', name: long(90_000) }))
    expect(structuralSnapshot(wordy).length).toBeLessThan(2_000)

    const rules = [{ ...policy().rules[0]!, question: long(30_000) }]
    const huge = using(policy({ rules }))
    expect(structuralSnapshot(huge).length).toBeLessThan(2_000)
    expect(deltaCountOf(since(huge, huge))).toBe(0)
    // Its earlier questions are not known, so none is called new or answered.
    const delta = since(huge, using(policy({ version: '2.0.0' })))
    expect(delta.questions).toEqual({ new: [], resolved: [] })
    expect(delta.ruleChanges).toEqual(['policy Acme rules 2.0.0 applied in place of version 1.0.0, and its earlier questions were too long to keep'])
  })

  it('leaves the checks out when the drawing itself fills the baseline', () => {
    const full = { ...using(policy()), nodes: [{ ...node('db', 'database'), notes: long(89_900) }] }
    expect(structuralSnapshot(full).length).toBeLessThan(100_000)
    expect(deltaCountOf(since(full, full))).toBe(0)
  })

  it('tells policy changes in the summary for a pull request', () => {
    const after = using(policy())
    const before = readSnapshot(structuralSnapshot(drawing), after)!
    const summary = changeSummaryOf(before, after, packsFor(after, registry))
    expect(summary).toContain('### Rules and policies\n- policy Acme rules 1.0.0 applied')
    expect(summary).toContain(owner)
    expect(summary).not.toContain('No architectural changes')
  })
})
