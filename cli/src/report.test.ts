import { describe, expect, it } from 'vitest'
import type { Finding } from '../../src/rules/types.ts'
import { model, node } from '../../src/testing/fixtures.ts'
import { blockingText } from './report.ts'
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
