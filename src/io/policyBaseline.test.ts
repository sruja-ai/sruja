import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { createRegistry, packsFor } from '../packs/registry.ts'
import { runRules } from '../rules/engine.ts'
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
    expect(since(drawing, using(policy())).questions).toEqual({ new: [owner], resolved: [], unverified: [] })
    const removed = since(using(policy()), drawing)
    expect(removed.questions).toEqual({ new: [], resolved: [], unverified: [] })
    expect(removed.ruleChanges).toContainEqual(expect.stringContaining('No longer shown under current review settings · acme/owner'))
    expect(deltaCountOf(since(using(policy()), using(policy())))).toBe(0)

    const second = { ...policy().rules[0]!, id: 'region', question: 'Which region holds this store?' }
    const edited = since(using(policy()), using(policy({ rules: [...policy().rules, second] })))
    expect(edited.questions).toEqual({ new: [second.question], resolved: [], unverified: [] })
    expect(edited.ruleChanges).toEqual(['policy Acme rules 1.0.0 changed under the same version'])
  })

  it('notices an edit to words the baseline does not keep', () => {
    const delta = since(using(policy()), using(policy({ description: 'Other words.' })))
    expect(delta).toMatchObject({ questions: { new: [], resolved: [], unverified: [] }, ruleChanges: ['policy Acme rules 1.0.0 changed under the same version'] })
  })

  it('does not call a question answered that was never asked', () => {
    const asked = policy().rules[0]!
    const never = using(policy({ rules: [{ ...asked, defaultOff: true }, { ...asked, id: 'inside', inside: true, appliesTo: ['edge'] }] }))
    expect(since(never, drawing).questions).toEqual({ new: [], resolved: [], unverified: [] })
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
    expect(delta.questions).toEqual({ new: [], resolved: [], unverified: [] })
    expect(delta.ruleChanges).toEqual(['policy Acme rules 2.0.0 applied in place of version 1.0.0, and its earlier questions were too long to keep'])
  })

  it('tells an edit that the fields it keeps do not show', () => {
    const plain = policy({ maintainer: '', description: '' })
    const cleared = { ...plain, rules: plain.rules.map((rule) => ({ ...rule, why: '' })) }
    expect(since(using(plain), using(cleared)).ruleChanges).toEqual(['policy Acme rules 1.0.0 changed under the same version'])
    const noted = { ...plain, teamMetadata: { owner: 'platform' } }
    expect(deltaCountOf(since(using(noted), using(plain)))).toBe(1)
  })

  it('does not call a question new that the policy turns off now, when its earlier checks were not kept', () => {
    const wordy = policy({ rules: [{ ...policy().rules[0]!, question: long(30_000) }], turnsOff: ['core-db-no-backup'] })
    const grown = { ...using({ ...wordy, description: 'Other words.' }), nodes: [...drawing.nodes, node('ledger', 'database', { engine: 'postgres' })] }
    const live = new Set(runRules(grown, packsFor(grown, registry)).map((finding) => finding.question))
    const { questions } = since(using(wordy), grown)
    expect(questions.new.filter((question) => !live.has(question))).toEqual([])
  })

  it('stays within what the command line reads, down to one checksum of all policies', () => {
    const ten = Array.from({ length: 10 }, (_, at) => policy({ id: `p${at}`, name: long(200), version: long(200) }))
    for (const notes of [90_000, 95_000, 99_000, 99_700]) {
      const full = { ...using(...ten), nodes: [{ ...node('db', 'database'), notes: long(notes) }] }
      const snapshot = structuralSnapshot(full)
      expect(snapshot.length).toBeLessThanOrEqual(100_000)
      expect(deltaCountOf(deltaSince(snapshot, full, packsFor(full, registry)))).toBe(0)
      const changed = { ...full, policies: ten.slice(1) }
      const changes = deltaSince(snapshot, changed, packsFor(changed, registry)).ruleChanges
      expect(changes.filter(line => !line.startsWith('No longer shown'))).toHaveLength(1)
      if (changes.some(line => line.includes('removed') && !line.includes('too long'))) {
        expect(changes).toContainEqual(expect.stringContaining('p0/owner'))
      }
    }
  })

  it('does not call a question answered when the earlier checks of its policy were not kept', () => {
    const inside = [{ ...policy().rules[0]!, question: long(30_000), appliesTo: ['service'] }]
    const reviewed = using(policy({ rules: inside }))
    const emptied = { ...using(policy()), nodes: [] }
    expect(since(reviewed, emptied).questions.resolved).not.toContain(owner)
  })

  it('claims nothing about policies when the baseline had no room for them', () => {
    const base = structuralSnapshot({ ...drawing, nodes: [{ ...drawing.nodes[0]!, notes: 'x' }] }).length - 1
    const filledTo = (length: number, ...policies: Policy[]) => ({ ...using(...policies), nodes: [{ ...drawing.nodes[0]!, notes: long(length - base) }] })
    for (const length of [99_960, 99_964, 99_965, 99_990, 100_000, 100_001, 120_000]) {
      const full = filledTo(length, policy())
      const snapshot = structuralSnapshot(full)
      if (length <= 100_000) expect(snapshot.length).toBeLessThanOrEqual(100_000)
      expect(deltaCountOf(deltaSince(snapshot, full, packsFor(full, registry)))).toBe(0)
    }
    const over = filledTo(100_001, policy())
    const none = { ...over, policies: [] }
    expect(deltaSince(structuralSnapshot(over), none, packsFor(none, registry)).ruleChanges).toHaveLength(1)
  })

  it('compares a stored diagram whose policies were never checked', () => {
    const raw = { ...drawing, policies: [{}, policy()] } as unknown as typeof drawing
    expect(since(drawing, raw).questions.new).toEqual([owner])
    expect(readSnapshot(structuralSnapshot(raw), raw)?.policies).toEqual([policy()])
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
