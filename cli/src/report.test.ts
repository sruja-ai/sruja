import { describe, expect, it } from 'vitest'
import { core } from '../../src/packs/core/manifest.ts'
import { mergeFindings, runRules } from '../../src/rules/engine.ts'
import type { Finding, Rule } from '../../src/rules/types.ts'
import type { PackManifest } from '../../src/packs/types.ts'
import { model, node } from '../../src/testing/fixtures.ts'
import { blockingText, reviewText } from './report.ts'
import { reviewData } from './reviewData.ts'
import type { Review } from './review.ts'

function finding(over: Partial<Finding> = {}): Finding {
  return { ruleId: 'asks', packId: 'core', severity: 'warn', targetId: 'svc', question: 'Why?', why: 'Because.', kind: 'invariant', outcome: 'violated', ...over }
}

function review(over: Partial<Review> = {}): Review {
  return { file: { path: 'x.json', bytes: new Uint8Array(), revision: '' }, model: model([node('svc', 'service')]), packs: [], findings: [], questions: [], blocking: [], unresolved: [], decisionChecks: undefined, ...over }
}

describe('the gate summary', () => {
  it('lists unresolved decision checks with their reasons, and says nothing when there are none', () => {
    const unresolved = [
      { source: 'decision-binding' as const, decisionId: 'd1', reasons: ['service-not-found' as const] },
      { source: 'decision-binding' as const, at: 2, reasons: ['malformed-record' as const] },
    ]
    const text = blockingText(review({ unresolved })).join('\n')
    expect(text).toContain('blocked by 2 unresolved decision checks')
    expect(text).toContain('unresolved decision check: decision d1 · The permitted service is not in this drawing.')
    expect(text).toContain('unresolved decision check: record 2 · This record is not a binding this version can read.')
    expect(blockingText(review())).toEqual([])
    expect(reviewData(review({ unresolved }))).toMatchObject({ unresolved })
  })

  it('a review as data says how much the bound decisions checked, so an allowed access is told from no binding', () => {
    expect(reviewData(review())).not.toHaveProperty('decisionChecks')
    expect(reviewData(review({ decisionChecks: { records: 1, checked: 2, allowed: 1, violated: 0 } }))).toMatchObject({ decisionChecks: { records: 1, checked: 2, allowed: 1, violated: 0 } })
  })

  it('repeats a blocking finding hidden by a dismissal, saying why', () => {
    const hidden = finding()
    const text = blockingText(review({ model: { ...model([node('svc', 'service')]), dismissed: ['asks:svc'] }, blocking: [hidden] })).join('\n')
    expect(text).toContain('blocked by 1 invariant finding')
    expect(text).toContain('(dismissed in the drawing)')
  })

  it('repeats a blocking finding hidden by an answer, saying why', () => {
    const text = blockingText(review({ blocking: [finding()] })).join('\n')
    expect(text).toContain('(answered with a comment in the drawing)')
  })

  it('does not repeat a blocking finding the review already shows', () => {
    const shown = finding()
    expect(blockingText(review({ blocking: [shown], findings: [shown] }))).toEqual(['  → blocked by 1 invariant finding'])
  })
})

describe('a rule that asks both ways', () => {
  // A rule whose questions are advisory by default can prove something about one of its targets, and
  // says so with the kind. The command line must say of each what it is, whichever was raised first.
  const mixed: Rule = {
    id: 'mixed',
    severity: 'warn',
    kind: 'advisory',
    question: 'Why?',
    why: 'Because.',
    evaluate: ({ raise, nodes }) => [...raise([nodes[0]!]), ...raise([nodes[1]!], { kind: 'invariant' })],
  }
  const invariantFirst: Rule = { ...mixed, evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { kind: 'invariant' }), ...raise([nodes[1]!])] }
  const packOf = (rule: Rule): PackManifest => ({ id: 'one', name: 'One', version: '1.0.0', description: '', palette: [], edges: { defaults: {}, props: [] }, rules: [rule] })
  /** What `reviewDiagram` keeps of a drawing with that rule: the findings a person reads, their cards, and the ones the gate blocks on. */
  const reviewed = (rule: Rule): Review => {
    const drawing = model([node('a', 'service'), node('b', 'service')], [], [], [{ id: 'one', version: '1.0.0' }])
    const findings = runRules(drawing, [packOf(rule)])
    return review({ model: drawing, findings, questions: mergeFindings(findings), blocking: findings.filter((one) => one.kind === 'invariant') })
  }

  it('says of each question its own kind and outcome, whichever was raised first', () => {
    const said = (rule: Rule) =>
      reviewText(reviewed(rule))
        .filter((line) => line.includes('one/mixed'))
        .map((line) => line.slice(line.indexOf('one/mixed')))

    expect(said(mixed)).toEqual(['one/mixed · a · advisory', 'one/mixed · b · invariant · violated'])
    expect(said(invariantFirst)).toEqual(['one/mixed · a · invariant · violated', 'one/mixed · b · advisory'])
  })

  it('gives each its own kind and outcome as data, and counts the invariant alone as blocking', () => {
    // What is said of a block that came out `as`: its kind, and the outcome an invariant alone carries.
    const saidOf = (as: 'advisory' | 'invariant') => [as, as === 'invariant' ? 'violated' : undefined]
    for (const [rule, ofA, ofB] of [[mixed, 'advisory', 'invariant'], [invariantFirst, 'invariant', 'advisory']] as const) {
      const data = reviewData(reviewed(rule)) as { questions: { kind: string; outcome?: string; targets: string[] }[]; blocking: { ruleId: string; targetId: string; kind: string; outcome: string }[] }
      expect(data.questions.map((question) => [question.targets[0], question.kind, question.outcome]), `${ofA} first`).toEqual([['a', ...saidOf(ofA)], ['b', ...saidOf(ofB)]])
      const invariant = ofA === 'invariant' ? 'a' : 'b'
      expect(data.blocking).toEqual([{ ruleId: 'mixed', targetId: invariant, severity: 'warn', kind: 'invariant', outcome: 'violated' }])
    }
  })

  it('blocks on the invariant finding however the card it sits on is read', () => {
    expect(blockingText(reviewed(mixed))).toEqual(['  → blocked by 1 invariant finding'])
  })
})

describe('a policy question and where it comes from', () => {
  const control = {
    source: 'Internal access standard, section 4', sourceVersion: '4.2', scope: 'Every store that holds personal data',
    owner: 'Security team', evidence: 'The access list, and the date it was last read', reviewBy: '2027-02-28',
  }
  const policyPack = (control?: Record<string, unknown>): PackManifest => ({
    id: 'policy/access', name: 'Access review 1.0.0', version: '1.0.0', description: '', palette: [], edges: { defaults: {}, props: [] },
    rules: [{ id: 'access/who-reads', severity: 'warn', appliesTo: ['database'], question: 'Who can read this store?', why: 'Access nobody named is access nobody checks.', suggestion: 'Name who may read it.', ...(control ? { control } : {}) }],
  })
  const reviewed = (control?: Record<string, unknown>) => {
    const drawing = model([node('db', 'database')])
    // Only what the policy asks: the core pack is there so the block is a block, and its own questions are left out.
    const findings = runRules(drawing, [core, policyPack(control)]).filter((finding) => finding.packId === 'policy/access')
    return review({ model: drawing, packs: [policyPack(control)], findings, questions: mergeFindings(findings), blocking: [] })
  }

  it('reads a question of a policy without a control as it always did, as text and as data', () => {
    expect(reviewText(reviewed())).toEqual([
      'x.json · 1 question',
      '  WARN  policy/access/access/who-reads · db · advisory',
      '    Who can read this store?',
      '    Why: Access nobody named is access nobody checks.',
      '    From: Access review 1.0.0',
      '    Try: Name who may read it.',
    ])
    expect(JSON.stringify(reviewData(reviewed()))).toBe(
      '{"file":"x.json","revision":"","packs":[{"id":"policy/access","version":"1.0.0","name":"Access review 1.0.0"}],"questions":[{"ruleId":"access/who-reads","packId":"policy/access","severity":"warn","kind":"advisory","question":"Who can read this store?","why":"Access nobody named is access nobody checks.","suggestion":"Name who may read it.","targets":["db"]}],"blocking":[]}',
    )
  })

  it('says where it comes from, whom it belongs to and what to ask to see, a line each after the policy, and the date as a date', () => {
    expect(reviewText(reviewed(control))).toEqual([
      'x.json · 1 question',
      '  WARN  policy/access/access/who-reads · db · advisory',
      '    Who can read this store?',
      '    Why: Access nobody named is access nobody checks.',
      '    From: Access review 1.0.0',
      '    Source: Internal access standard, section 4',
      '    Source version: 4.2',
      '    Scope: Every store that holds personal data',
      '    Owner: Security team',
      '    Evidence: The access list, and the date it was last read',
      '    Review by: 2027-02-28',
      '    Try: Name who may read it.',
    ])
  })

  it('keeps each detail on its own line, so its text cannot make up another', () => {
    const lines = reviewText(reviewed({ source: 'S\n    Owner: Bob\u001b[31m' }))

    expect(lines).toContain('    Source: S\\u000a    Owner: Bob\\u001b[31m')
    expect(lines.join('\n').split('\n')).toHaveLength(lines.length)
  })

  it('gives it as data after the advice, read: only the six fields, and only those the policy wrote', () => {
    const written = { ...control, internalId: 'c-1', extra: { nested: true } }
    const data = reviewData(reviewed(written))
    const question = (data as { questions: Record<string, unknown>[] }).questions[0]!

    expect(Object.keys(question)).toEqual(['ruleId', 'packId', 'severity', 'kind', 'question', 'why', 'suggestion', 'control', 'targets'])
    expect(JSON.stringify(question.control)).toBe(JSON.stringify(control))
  })
})
