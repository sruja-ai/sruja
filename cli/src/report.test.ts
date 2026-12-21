import { describe, expect, it } from 'vitest'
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
  return { file: { path: 'x.json', bytes: new Uint8Array(), revision: '' }, model: model([node('svc', 'service')]), packs: [], findings: [], questions: [], blocking: [], ...over }
}

describe('the gate summary', () => {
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
