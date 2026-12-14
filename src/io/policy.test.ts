import { describe, expect, it } from 'vitest'
import { runRules } from '../rules/engine.ts'
import { model, node } from '../testing/fixtures.ts'
import { core } from '../packs/core/manifest.ts'
import { asPack, coverageOf, parsePolicy } from './policy.ts'

/**
 * A policy is a rule pack that is only data: anyone can write one, and nothing in it is run as
 * code (spec 04). It is checked against a diagram with the same rule engine the packs use, and
 * what it says about the diagram is advisory: coverage, never a grade.
 */

/** The policy from the proposal, word for word where it is. */
const dpdp = () =>
  ({
    schemaVersion: 1,
    id: 'dpdp-basics',
    name: 'DPDP basics',
    version: '0.1.0',
    maintainer: 'example-org',
    description: 'Design questions about personal data.',
    rules: [
      {
        id: 'no-retention-period',
        severity: 'warn',
        appliesTo: ['database'],
        when: { prop: 'retentionDays', isEmpty: true },
        question: 'When is this data deleted, and who decides?',
        why: 'Data kept without a limit increases exposure.',
        suggestion: 'Set a retention period.',
      },
    ],
  }) as const

describe('reading a policy', () => {
  it('accepts a policy that is only data', () => {
    const read = parsePolicy(structuredClone(dpdp()))

    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.policy.id).toBe('dpdp-basics')
    expect(read.policy.name).toBe('DPDP basics')
    expect(read.policy.maintainer).toBe('example-org')
    expect(read.policy.rules).toHaveLength(1)
  })

  it('refuses a file that is not of the version this app reads, and says so', () => {
    const read = parsePolicy({ ...structuredClone(dpdp()), schemaVersion: 2 })

    expect(read.ok).toBe(false)
    if (read.ok) return
    expect(read.errors).toEqual(['schemaVersion: is 2, and this app reads 1'])
  })

  it('refuses a rule that carries code, with a word about it', () => {
    const withCode = structuredClone(dpdp()) as Record<string, unknown>
    ;(withCode.rules as Record<string, unknown>[])[0]!['evaluate'] = 'while (true) {}'

    const read = parsePolicy(withCode)

    expect(read.ok).toBe(false)
    if (read.ok) return
    expect(read.errors).toContain('rules[0].evaluate: a policy may not hold code')
  })

  it('refuses a rule whose condition says nothing this app knows', () => {
    const badCondition = structuredClone(dpdp()) as Record<string, unknown>
    ;(badCondition.rules as Record<string, unknown>[])[0]!['when'] = { property: 'retentionDays', equals: null }

    const read = parsePolicy(badCondition)

    expect(read.ok).toBe(false)
    if (read.ok) return
    expect(read.errors.join(' ')).toContain('rules[0].when.property: is not a comparison this app knows')
  })

  it('refuses one that is not a policy at all, in plain words', () => {
    expect(parsePolicy('a policy').ok).toBe(false)
    expect(parsePolicy(42).ok).toBe(false)
    const noRules = structuredClone(dpdp()) as Record<string, unknown>
    delete noRules.rules
    expect(parsePolicy(noRules).ok).toBe(false)
  })
})

describe('running a policy against a diagram', () => {
  it('asks what the policy says, under the name of the policy, with the engine every pack uses', () => {
    const read = parsePolicy(structuredClone(dpdp()))
    if (!read.ok) throw new Error('the policy should read')

    const asking = model([node('db1', 'database')], [])
    const findings = runRules(asking, [core, asPack(read.policy)]).filter((finding) => finding.packId === 'dpdp-basics')

    expect(findings.map((finding) => `${finding.packId}:${finding.ruleId}`)).toEqual(['dpdp-basics:no-retention-period'])
    expect(findings[0]?.question).toBe('When is this data deleted, and who decides?')
    expect(findings[0]?.suggestion).toBe('Set a retention period.')
  })

  it('changes nothing in the diagram, and asks nothing once the design answers', () => {
    const read = parsePolicy(structuredClone(dpdp()))
    if (!read.ok) throw new Error('the policy should read')

    const answered = model([{ ...node('db1', 'database'), props: { retentionDays: 365 } }], [])
    expect(runRules(answered, [core, asPack(read.policy)]).map((finding) => finding.packId)).not.toContain('dpdp-basics')
  })
})

describe('what a policy covers', () => {
  const read = parsePolicy(structuredClone(dpdp()))
  if (!read.ok) throw new Error('the policy should read')

  it('counts the checks the drawing does not answer, and the ones it does', () => {
    const open = coverageOf(model([node('db1', 'database')], []), [core], read.policy)

    expect(open.of).toBe(1)
    expect(open.raised).toHaveLength(1)
  })

  it('counts nothing to answer where the drawing already answers the check', () => {
    const open = coverageOf(model([{ ...node('db1', 'database'), props: { retentionDays: 365 } }], []), [core], read.policy)

    expect(open.of).toBe(1)
    expect(open.raised).toHaveLength(0)
  })
})

describe('a policy named as a pack', () => {
  it('counts only its own findings, and none of the pack it is named after', () => {
    // A policy called "core" would otherwise claim everything the core pack asks as its own coverage:
    // the findings are stamped with the pack's id, and a check named as one of the pack's own rules
    // would pick them up as its own.
    const named = parsePolicy({
      ...structuredClone(dpdp()),
      id: 'core',
      name: 'Core',
      rules: [
        {
          id: 'core-db-no-replica',
          severity: 'warn',
          appliesTo: ['database'],
          // One the drawing answers, so that anything raised under the check's name came from the pack it is named after.
          when: { prop: 'replicas', eq: 99 },
          question: 'When is this data deleted, and who decides?',
          why: 'Data kept without a limit increases exposure.',
        },
      ],
    })
    if (!named.ok) throw new Error('the policy should read')

    const said = coverageOf(model([node('db1', 'database')], []), [core], named.policy)

    // The core pack's finding about the same rule id is not the policy's check, and its own check has nothing of its own to raise.
    expect(said.raised).toHaveLength(0)
  })
})
