import { describe, expect, it } from 'vitest'
import { deltaSince, structuralSnapshot } from '../io/reviewDelta.ts'
import { core } from '../packs/core/manifest.ts'
import { createRegistry, packsFor } from '../packs/registry.ts'
import { runRules } from '../rules/engine.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { APPLIED_POLICY_LIMIT, applyPolicy, planPolicy, removePolicy, turnedOffQuestions, withReadablePolicies } from './appliedPolicies.ts'
import type { Model } from './types.ts'
import { parseModel } from './validate.ts'

const policy = (patch: Partial<Policy> = {}): Policy => ({
  schemaVersion: 1,
  id: 'acme',
  name: 'Acme rules',
  version: '1.0.0',
  maintainer: 'Platform team',
  description: 'What our team asks.',
  rules: [{ id: 'owner', severity: 'warn', appliesTo: ['database'], question: 'Who runs this store?', why: 'Someone has to be called.' }],
  ...patch,
})

const registry = createRegistry([])
const ask = (diagram: Model) => runRules(diagram, packsFor(diagram, registry))
const apply = (diagram: Model, one: Policy) => applyPolicy(diagram, planPolicy(diagram, one, [core]))

const drawing = model([node('api', 'service'), node('db', 'database')], [edge('api', 'db')])
const known = ask(drawing)

describe('a policy applied to a diagram', () => {
  it('adds its questions under its own name and version, and leaves the others as they were', () => {
    const applied = apply(drawing, policy())
    const findings = ask(applied)

    expect(findings.filter((finding) => finding.packId !== 'policy/acme')).toEqual(known)
    expect(findings.find((finding) => finding.packId === 'policy/acme')).toMatchObject({ ruleId: 'acme/owner', targetId: 'db', question: 'Who runs this store?' })
    expect(packsFor(applied, registry).at(-1)).toMatchObject({ id: 'policy/acme', name: 'Acme rules 1.0.0' })
  })

  it('says in the preview that an invariant it names is still raised', () => {
    const { lines } = planPolicy(drawing, policy({ turnsOff: ['core-timeout-budget', 'core-db-no-backup'] }), [core])
    expect(lines.filter((line) => line.startsWith('No longer asked: ')).map((line) => line.endsWith('It is still raised where it blocks.'))).toEqual([true, false])
  })

  it('lists the questions it turns off by name, leaves out ids no pack has, and marks those still raised', () => {
    const applied = apply(drawing, policy({ turnsOff: ['core-timeout-budget', 'core-db-no-backup', 'gone'] }))
    expect(turnedOffQuestions(packsFor(applied, registry)).map(({ ruleId, policies, blocks }) => [ruleId, policies, blocks]).toSorted()).toEqual([
      ['core-db-no-backup', ['Acme rules 1.0.0'], false],
      ['core-timeout-budget', ['Acme rules 1.0.0'], true],
    ])
  })

  it('counts a question once when two policies turn it off', () => {
    const off = { turnsOff: ['core-db-no-backup'] }
    const both = apply(apply(drawing, policy(off)), policy({ id: 'other', name: 'Other rules', ...off }))
    expect(turnedOffQuestions(packsFor(both, registry))).toMatchObject([{ ruleId: 'core-db-no-backup', policies: ['Acme rules 1.0.0', 'Other rules 1.0.0'] }])
  })

  it('says in the preview when another policy keeps a question off', () => {
    const off = { turnsOff: ['core-db-no-backup'] }
    const both = apply(apply(drawing, policy(off)), policy({ id: 'other', ...off }))
    expect(planPolicy(both, policy(), [core]).lines.slice(1)).toEqual([expect.stringMatching(/^Not asked either way: .+ Another policy turns it off\.$/)])
    expect(planPolicy(apply(drawing, policy(off)), policy(), [core]).lines.slice(1)).toEqual([expect.stringMatching(/^Asked again: /)])
  })

  it('turns off advisory questions and never an invariant', () => {
    const advisory = known.find((finding) => finding.kind !== 'invariant')!
    // The timeout budget is an invariant: the caller gives up after its callee may still be working.
    const chain = model(
      [node('web', 'service'), node('api', 'service'), node('db', 'database')],
      [edge('web', 'api', { timeoutMs: 1000, retries: 0 }), edge('api', 'db', { timeoutMs: 5000, retries: 0 })],
    )
    const invariants = ask(chain).filter((finding) => finding.kind === 'invariant')
    expect(invariants.length).toBeGreaterThan(0)

    const off = policy({ turnsOff: [advisory.ruleId, ...invariants.map((finding) => finding.ruleId)] })
    expect(ask(apply(drawing, off)).map((finding) => finding.ruleId)).not.toContain(advisory.ruleId)
    expect(ask(apply(chain, off)).filter((finding) => finding.kind === 'invariant')).toEqual(invariants)
  })

  it('previews an update and applies it in place', () => {
    const applied = apply(drawing, policy())
    const [rule] = policy().rules
    const next = policy({ version: '2.0.0', rules: [{ ...rule!, severity: 'high' }, { ...rule!, id: 'region', question: 'Which region?' }], turnsOff: ['core-db-no-backup', 'gone'] })

    expect(planPolicy(applied, next, [core]).lines).toEqual([
      'This diagram has version 1.0.0. The file is version 2.0.0.',
      'Changed check: Who runs this store?',
      'New check: Which region?',
      `No longer asked: ${core.rules!.find((one) => one.id === 'core-db-no-backup')!.question}`,
      'Turns off "gone", which no active pack asks',
    ])
    expect(apply(applied, next).policies).toEqual([next])
    expect(planPolicy(apply(applied, next), policy(), [core]).lines).toContain('Removed check: Which region?')
  })

  it('says when the content is different under the same version, and changes nothing when it is the same', () => {
    const applied = apply(drawing, policy())
    expect(apply(applied, policy())).toBe(applied)
    expect(planPolicy(applied, policy({ rules: [] }), [core]).lines[0]).toContain('other content under the same version')
  })

  it('refuses an id that cannot be part of a saved key, and more policies than a diagram holds', () => {
    expect(planPolicy(drawing, policy({ id: 'acme:x' }), [core]).problem).toContain('"acme:x"')
    const full: Model = { ...drawing, policies: Array.from({ length: APPLIED_POLICY_LIMIT }, (_, at) => policy({ id: `p${at}` })) }
    expect(apply(full, policy())).toBe(full)
    expect(apply(full, policy({ id: 'p1', version: '2.0.0' })).policies).toHaveLength(APPLIED_POLICY_LIMIT)
  })

  it('leaves nothing behind when it is removed', () => {
    expect(removePolicy(apply(drawing, policy()), 'acme')).toEqual(drawing)
    expect(removePolicy(drawing, 'acme')).toBe(drawing)
  })

  it('survives a file, and one that does not read is left out with a warning', async () => {
    const applied = apply(drawing, policy({ turnsOff: ['core-db-no-backup'] }))
    const read = await parseModel(JSON.parse(JSON.stringify(applied)), [core])
    expect(read).toMatchObject({ ok: true, warnings: [], model: { policies: applied.policies } })

    const proving = { ...policy({ id: 'other' }), rules: [{ ...policy().rules[0], kind: 'invariant' }] }
    const mixed = await parseModel({ ...applied, policies: [policy(), proving, policy()] }, [core])
    expect(mixed).toMatchObject({
      ok: true,
      model: { policies: [policy()] },
      warnings: ['policies[1]: rules[0].kind: must be "advisory", so it is left out', 'policies[2]: "acme" is already applied, so it is left out'],
    })
  })

  it('keeps the fields this version does not know when a diagram is read', async () => {
    const noted = { ...policy(), teamMetadata: { owner: 'platform' }, rules: [{ ...policy().rules[0]!, reviewedBy: 'Asha', control: { internalId: 'c-1', owner: 'Security team', reviewedAt: '2026-12-01' } }] }
    expect(await parseModel({ ...drawing, policies: [noted] }, [core])).toMatchObject({ ok: true, warnings: [], model: { policies: [noted] } })
  })

  it('keeps a policy whose control is written wrong, goes on asking its questions, and shows only what can be read', async () => {
    const control = { owner: 42, reviewBy: '2027-02-30', source: 'Internal access standard', evidence: 'x'.repeat(501) }
    const kept = { ...policy(), rules: [{ ...policy().rules[0]!, control }] }
    const read = await parseModel(JSON.parse(JSON.stringify({ ...drawing, policies: [kept] })), [core])

    expect(read).toMatchObject({ ok: true, warnings: [], model: { policies: [kept] } })
    expect(read.ok && ask(read.model).find((finding) => finding.packId === 'policy/acme')).toMatchObject({ targetId: 'db', question: 'Who runs this store?', control: { source: 'Internal access standard' } })
  })

  it('leaves out a hostile entry with a warning, and keeps the policies around it', async () => {
    let nested: unknown = { prop: 'engine', isSet: true }
    for (let level = 0; level < 5000; level += 1) nested = { not: nested }
    const withRule = (when: unknown) => ({ ...policy(), id: 'bad', rules: [{ ...policy().rules[0]!, when }] })
    const hostile = [{ schemaVersion: { toString: null } }, withRule(nested), withRule({ prop: 'replicas', gt: { toString: null, valueOf: null } }), { ...policy(), id: 'bad', rules: [{ ...policy().rules[0]!, ref: {} }] }]
    const read = await parseModel({ ...drawing, policies: [policy(), ...hostile, policy({ id: 'other' })] }, [core])

    expect(read).toMatchObject({ ok: true, model: { policies: [policy(), policy({ id: 'other' })] } })
    expect(read.ok && read.warnings).toEqual([
      expect.stringContaining('policies[1]: schemaVersion: is not a number'),
      'policies[2]: the policy: is nested deeper than 32 levels, so it is left out',
      'policies[3]: rules[0].when.gt: must be a number, so it is left out',
      'policies[4]: rules[0].ref: must be text, so it is left out',
    ])
  })

  it('never runs a stored policy that was not checked', () => {
    const proving = { ...policy(), id: 'proves', rules: [{ ...policy().rules[0]!, kind: 'invariant' }] }
    const stored = { ...drawing, policies: [{}, proving, policy()] } as unknown as Model
    expect(ask(stored)).toEqual(ask(apply(drawing, policy())))
    expect(ask({ ...drawing, policies: {} } as unknown as Model)).toEqual(known)

    const warnings: string[] = []
    expect(withReadablePolicies(stored, warnings).policies).toEqual([policy()])
    expect(warnings).toHaveLength(2)
    expect(withReadablePolicies(drawing)).toBe(drawing)
  })

  it('is a change since the last review', () => {
    const snapshot = structuralSnapshot(drawing)
    const applied = apply(drawing, policy())

    expect(snapshot).not.toContain('policies')
    expect(deltaSince(snapshot, applied, packsFor(applied, registry)).ruleChanges).toEqual(['policy Acme rules 1.0.0 applied'])
    expect(deltaSince(structuralSnapshot(applied), applied, packsFor(applied, registry)).ruleChanges).toEqual([])
    expect(deltaSince(structuralSnapshot(applied), drawing, [core]).ruleChanges).toEqual(['policy Acme rules 1.0.0 removed', expect.stringContaining('acme/owner')])
    // A check edited without a new version is a change too.
    const edited = { ...applied, policies: [policy({ rules: [{ ...policy().rules[0]!, severity: 'high' }] })] }
    expect(deltaSince(structuralSnapshot(applied), edited, packsFor(edited, registry)).ruleChanges).toEqual(['policy Acme rules 1.0.0 changed under the same version'])
    const next = { ...applied, policies: [policy({ version: '1.1.0' })] }
    expect(deltaSince(structuralSnapshot(applied), next, packsFor(next, registry)).ruleChanges).toEqual(['policy Acme rules 1.1.0 applied in place of version 1.0.0'])
  })
})
