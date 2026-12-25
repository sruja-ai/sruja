import { describe, expect, it } from 'vitest'
import type { Model, Props } from '../model/types.ts'
import { runRules } from '../rules/engine.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { core } from '../packs/core/manifest.ts'
import { manifest as componentDesign } from '../packs/componentDesign/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { asPack, coverageOf, parsePolicy, type CheckResult } from './policy.ts'
import type { Condition } from '../rules/conditions.ts'
import type { ConditionRule } from '../rules/types.ts'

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

  it('refuses a reused check ID even when the checks ask different questions', () => {
    const policy = dpdp()
    const result = parsePolicy({ ...policy, rules: [...policy.rules, { ...policy.rules[0], question: 'Who owns this store?' }] })

    expect(result).toEqual({ ok: false, errors: ['rules[1].id: "no-retention-period" is already used by another check in this policy'] })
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
    expect(open.checks).toMatchObject([{ status: 'raised', ruleId: 'no-retention-period' }])
  })

  it('counts nothing to answer where the drawing already answers the check', () => {
    const open = coverageOf(model([{ ...node('db1', 'database'), props: { retentionDays: 365 } }], []), [core], read.policy)

    expect(open.of).toBe(1)
    expect(open.checks).toMatchObject([{ status: 'notRaised', ruleId: 'no-retention-period' }])
  })

  it('keeps a policy question independent of review dismissals with the same rule ID', () => {
    const drawing = { ...model([node('db1', 'database')], []), dismissed: ['no-retention-period:db1'] }

    expect(coverageOf(drawing, [core], read.policy).checks).toMatchObject([{ status: 'raised' }])
  })

  it('checks a question that an applied policy turns off under the same id', () => {
    const applied = { ...core, id: 'policy/other', rules: [], turnsOff: ['no-retention-period'] }

    expect(coverageOf(model([node('db1', 'database')], []), [core, applied], read.policy).checks).toMatchObject([{ status: 'raised' }])
  })

  it('carries the control of a check, as it can be read, to the result of the check however it comes out', () => {
    const rule = dpdp().rules[0]
    const control = { source: 'Internal access standard', owner: 'Security team', internalId: 'c-1', reviewBy: '2027-02-30' }
    const withControl = parsePolicy({ ...dpdp(), rules: [{ ...rule, control }] })
    if (!withControl.ok) throw new Error(withControl.errors.join(' '))
    const result = (drawing: Model) => coverageOf(drawing, [core], withControl.policy).checks[0]

    expect(result(model([node('db1', 'database')], []))).toMatchObject({ status: 'raised', control: { source: 'Internal access standard', owner: 'Security team' } })
    expect(result(model([{ ...node('db1', 'database'), props: { retentionDays: 365 } }], []))).toMatchObject({ status: 'notRaised', control: { source: 'Internal access standard', owner: 'Security team' } })
    expect('control' in coverageOf(model([node('db1', 'database')], []), [core], read.policy).checks[0]!).toBe(false)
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
    expect(said.checks).toMatchObject([{ status: 'notRaised' }])
  })
})

describe('policy check results', () => {
  const read = parsePolicy({
    schemaVersion: 1,
    id: 'stores',
    name: 'Stores',
    version: '0.1.0',
    maintainer: 'example-org',
    description: 'Questions about stores and queues.',
    rules: [
      {
        id: 'stores-no-backups',
        severity: 'warn',
        appliesTo: ['database'],
        when: { prop: 'backups', eq: false },
        question: 'If this store is lost, what is restored from?',
        why: 'Backups protect against what is written to every copy.',
      },
      {
        id: 'stores-no-dead-letter',
        severity: 'warn',
        appliesTo: ['queue'],
        when: { prop: 'deadLetter', eq: false },
        question: 'Where does a message go that keeps failing?',
        why: 'A message that cannot be handled is tried again and again.',
      },
      {
        id: 'stores-no-deletion',
        severity: 'warn',
        appliesTo: ['database'],
        when: { prop: 'deletionSupported', eq: false },
        question: 'How would an erasure request be fulfilled here?',
        why: 'A store that cannot delete on request leaves the answer to work done by hand.',
      },
      {
        id: 'stores-no-retention',
        severity: 'warn',
        appliesTo: ['database'],
        when: { prop: 'retentionDays', isEmpty: true },
        question: 'When is this data deleted?',
        why: 'Data kept without a limit grows in value and in exposure.',
      },
      {
        id: 'stores-one-copy',
        severity: 'warn',
        appliesTo: ['database'],
        when: { all: [{ prop: 'replicas', eq: 1 }, { not: { prop: 'stateful', eq: false } }] },
        question: 'What happens if the primary fails?',
        why: 'A store with one copy of the data is down for as long as the copy is.',
      },
      {
        id: 'stores-who-owns',
        severity: 'info',
        appliesTo: ['database'],
        question: 'Who owns this store?',
        why: 'A store nobody owns is nobody\u2019s to back up.',
      },
    ],
  })
  if (!read.ok) throw new Error(read.errors.join(' '))

  const resultFor = (ruleId: string, drawing: Model) =>
    coverageOf(drawing, [core], read.policy).checks.find((check) => check.ruleId === ruleId)

  const database = (props: Props = {}) => model([node('db1', 'database', props)], [])

  it('reports when a check has no matching targets', () => {
    expect(resultFor('stores-no-dead-letter', database())).toMatchObject({ status: 'noTargets' })
  })

  it('excludes stand-ins from eligible targets and missing information', () => {
    const standIn = { ...node('proxy', 'database', { replicas: 1 }), standIn: true as const }
    expect(resultFor('stores-one-copy', model([standIn]))).toMatchObject({ status: 'noTargets' })
    const drawn = node('db1', 'database', { replicas: 2, stateful: true })
    expect(resultFor('stores-one-copy', model([standIn, drawn]))).toMatchObject({ status: 'notRaised', missingInformation: false })
  })

  it('raises a database question only on the matching database', () => {
    const check = resultFor('stores-no-backups', model([node('db1', 'database'), node('q1', 'queue')], []))

    expect(check).toMatchObject({ status: 'raised', findings: [{ targetId: 'db1' }] })
  })

  it('updates the result when an explicit value is added', () => {
    const results = [database(), database({ backups: false }), database({ backups: true })].map((drawn) => resultFor('stores-no-backups', drawn))

    expect(results).toMatchObject([
      { status: 'raised', missingInformation: true },
      { status: 'raised', missingInformation: false },
      { status: 'notRaised', missingInformation: false },
    ])
  })

  it('reports missing information even when no question is raised', () => {
    expect(resultFor('stores-no-deletion', database())).toMatchObject({ status: 'notRaised', missingInformation: true })
  })

  it('treats null as missing information', () => {
    expect(resultFor('stores-no-retention', database({ retentionDays: null }))).toMatchObject({ status: 'raised', missingInformation: true })
  })

  it('reports missing information if any property in a combined condition is absent', () => {
    expect(resultFor('stores-one-copy', database({ replicas: 1 }))).toMatchObject({ status: 'raised', missingInformation: true })
    expect(resultFor('stores-one-copy', database({ replicas: 1, stateful: true }))).toMatchObject({ status: 'raised', missingInformation: false })
  })

  it.each<{ ruleId: string; props: Props; status: string }>([
    { ruleId: 'stores-no-backups', props: { backups: false }, status: 'raised' },
    { ruleId: 'stores-no-deletion', props: { deletionSupported: true }, status: 'notRaised' },
  ])('reports missing information across multiple targets when a check is $status', ({ ruleId, props, status }) => {
    const drawing = model([node('db1', 'database', props), node('db2', 'database')], [])

    expect(resultFor(ruleId, drawing)).toMatchObject({ status, missingInformation: true })
  })

  it('raises an unconditional question without a missing-information flag', () => {
    expect(resultFor('stores-who-owns', database())).toMatchObject({ status: 'raised', missingInformation: false })
  })
})

describe('policy condition paths', () => {
  const rule = dpdp().rules[0]
  const check = (drawing: Model, overrides: Partial<ConditionRule>) => {
    const read = parsePolicy({ ...dpdp(), rules: [{ ...rule, ...overrides }] })
    if (!read.ok) throw new Error(read.errors.join(' '))
    return coverageOf(drawing, [core, componentDesign], read.policy).checks[0]
  }

  it('uses the engine eligibility for structural edges and rules that opt in', () => {
    const onEdge = { appliesTo: ['edge'], when: { to: { prop: 'owner', isSet: false } } }
    const dependency = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b', { interaction: 'depends' })])
    const inProcess = model([node('a', 'component'), node('b', 'interface')], [edge('a', 'b')])
    for (const drawing of [dependency, inProcess]) {
      expect(check(drawing, onEdge)).toMatchObject({ status: 'noTargets' })
      expect(check(drawing, { ...onEdge, inside: true })).toMatchObject({ status: 'raised', missingInformation: true })
    }
  })

  it('distinguishes disabled checks from enabled checks with or without targets', () => {
    const drawing = model([node('db', 'database')])
    expect(check(drawing, { defaultOff: true })).toMatchObject({ status: 'disabled' })
    expect(check(model([]), { defaultOff: true })).toMatchObject({ status: 'disabled' })
    expect(check({ ...drawing, enabledRules: [rule.id] }, { defaultOff: true })).toMatchObject({ status: 'raised' })
    expect(check({ ...model([]), enabledRules: [rule.id] }, { defaultOff: true })).toMatchObject({ status: 'noTargets' })
  })

  it.each(['from', 'to'] as const)('reads missing evidence from the %s block of a connection', (end) => {
    const onEdge = { appliesTo: ['edge'], when: { [end]: { prop: 'owner', eq: 'ops' } } }
    const drawing = (owner: Props) => model(
      [node('a', 'service', end === 'from' ? owner : { owner: 'other' }),
        node('b', 'database', end === 'to' ? owner : { owner: 'other' })],
      [edge('a', 'b', { owner: 'ops' })],
    )
    expect(check(drawing({}), onEdge)).toMatchObject({ status: 'notRaised', missingInformation: true })
    expect(check(drawing({ owner: 'other' }), onEdge)).toMatchObject({ status: 'notRaised', missingInformation: false })
    expect(check(drawing({ owner: 'ops' }), onEdge)).toMatchObject({ status: 'raised', missingInformation: false })
  })

  it('follows nested incoming and outgoing filters through logical conditions', () => {
    const nodes = [node('a', 'service', { owner: 'ops' }), node('b', 'database'), node('c', 'service')]
    const paths: Partial<ConditionRule> = {
      when: { all: [
        { hasIncoming: { from: { prop: 'owner', eq: 'ops' } } },
        { any: [
          { not: { hasOutgoing: { prop: 'encrypted', eq: true, to: { prop: 'owner', eq: 'ops' } } } },
          { hasOutgoing: true },
        ] },
      ] },
    }
    const links = [edge('a', 'b'), edge('b', 'c', { encrypted: true })]
    expect(check(model(nodes, links), paths)).toMatchObject({
      status: 'raised',
      missingInformation: true,
      missingDetails: 'Missing information for c (owner).',
    })
    expect(check(model(nodes, links.slice(0, 1)), paths)).toMatchObject({ status: 'raised', missingInformation: false })
    const owned = nodes.map((block) => block.id === 'c' ? { ...block, props: { owner: 'ops' } } : block)
    expect(check(model(owned, links), paths)).toMatchObject({ status: 'raised', missingInformation: false })
    expect(check(model(owned, [edge('a', 'b'), edge('b', 'c')]), paths)).toMatchObject({
      status: 'raised',
      missingInformation: true,
      missingDetails: 'Missing information for b → c (encrypted).',
    })
  })

  it('checks shared evidence paths once across all eligible roots', () => {
    let ownerChecks = 0
    const unowned = new Proxy<Props>({ checked: true }, {
      getOwnPropertyDescriptor(props, property) {
        if (property === 'owner') ownerChecks++
        return Reflect.getOwnPropertyDescriptor(props, property)
      },
    })
    const nodes = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) =>
      node(id, 'service', id === 'a' ? unowned : { checked: true, owner: 'ops' }),
    )
    const links = nodes.flatMap((from) => nodes.filter((to) => from !== to).map((to) => edge(from.id, to.id)))
    let path: Condition = { prop: 'owner', eq: 'ops' }
    for (let level = 0; level < 4; level++) path = { hasOutgoing: { to: path } }
    // Matching short-circuits before the nested condition. Evidence still walks it.
    const when = { all: [{ prop: 'checked', eq: false }, path] }

    expect(check(model(nodes, links), { appliesTo: ['service'], when })).toMatchObject({
      status: 'notRaised',
      missingInformation: true,
      missingDetails: 'Missing information for a (owner).',
    })
    expect(ownerChecks).toBe(1)
  })

  it('lists each missing target and property once and caps the detail', () => {
    const drawing = model(['Orders', 'Payments', 'Shipping', 'Billing'].map((name) => node(name, 'database')))
    const absent = { prop: 'owner', eq: 'ops' }
    const when = { all: [absent, absent, { prop: 'region', eq: 'west' }] }

    expect(check(drawing, { when })).toMatchObject({
      status: 'notRaised',
      missingInformation: true,
      missingDetails: 'Missing information for Orders (owner), Orders (region), Payments (owner) and more.',
    })
  })
})

describe('what a missing detail is called', () => {
  const rule = dpdp().rules[0]
  /** A policy of one check, asking `when` of what `appliesTo` names. */
  const policyOf = (when: Condition, appliesTo: readonly string[] = ['database']) => {
    const read = parsePolicy({ ...dpdp(), rules: [{ ...rule, appliesTo, when }] })
    if (!read.ok) throw new Error(read.errors.join(' '))
    return read.policy
  }
  const patientStore = () => model([{ ...node('db1', 'database'), name: 'Patient DB' }])
  const checkOf = (drawing: Model, policy: ReturnType<typeof policyOf>, bundled?: readonly PackManifest[]) => coverageOf(drawing, [core], policy, bundled).checks[0]!

  it('is called what Properties calls it, where a pack that is on gives it a field', () => {
    const policy = policyOf({ prop: 'retentionDays', isEmpty: true })

    expect(coverageOf(patientStore(), [core, healthcare], policy).checks[0]).toMatchObject({
      missingDetails: 'Missing information for Patient DB (Retention (days)).',
    })
  })

  it('is called the same where that pack is switched off, which is then named', () => {
    const check = checkOf(patientStore(), policyOf({ prop: 'retentionDays', isEmpty: true }), [core, healthcare])

    expect(check).toMatchObject({ missingDetails: 'Missing information for Patient DB (Retention (days)).', packsSwitchedOff: [healthcare] })
  })

  it('is called for a connection as for a block', () => {
    const drawing = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b')])

    expect(checkOf(drawing, policyOf({ prop: 'encryptedInTransit', eq: false }, ['edge']), [core, healthcare])).toMatchObject({
      missingDetails: 'Missing information for a → b (Encrypted in transit).',
      packsSwitchedOff: [healthcare],
    })
  })

  it('is called by its key where no pack gives it a field, and no pack is named', () => {
    const check = checkOf(patientStore(), policyOf({ prop: 'owner', isEmpty: true }), [core, healthcare])

    expect(check).toMatchObject({ missingDetails: 'Missing information for Patient DB (owner).' })
    expect('packsSwitchedOff' in check).toBe(false)
  })

  it('names no pack whose detail is left out of the message', () => {
    // Three details are said and the fourth is "and more": the fourth is the one the pack that is off would show.
    const policy = policyOf({ all: [{ prop: 'backups', isEmpty: true }, { prop: 'replicas', isEmpty: true }, { prop: 'stateful', isEmpty: true }, { prop: 'retentionDays', isEmpty: true }] })
    const check = checkOf(patientStore(), policy, [core, healthcare])

    expect(check).toMatchObject({ missingDetails: 'Missing information for Patient DB (Backups), Patient DB (Replicas), Patient DB (Cannot be made again) and more.' })
    expect('packsSwitchedOff' in check).toBe(false)
  })

  it('changes nothing the policy finds', () => {
    /** What each check came to, without what it says is missing. */
    const found = (checks: readonly CheckResult[]) =>
      checks.map((check) => (check.status === 'raised' ? { status: check.status, findings: check.findings } : { status: check.status }))
    const asked = [policyOf({ prop: 'retentionDays', isEmpty: true }), policyOf({ prop: 'deletionSupported', eq: false })]

    for (const policy of asked) {
      const drawing = patientStore()
      expect(found(coverageOf(drawing, [core], policy, [core, healthcare]).checks)).toEqual(found(coverageOf(drawing, [core], policy).checks))
    }
  })
})
