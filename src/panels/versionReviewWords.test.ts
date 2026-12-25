import { describe, expect, it } from 'vitest'
import type { LinkReview, ReviewDecision, ReviewView } from '../io/linkReview.ts'
import { addressesIn, approvalWords, approvedBefore, decisionProblem, decisionRefusalWords, outcomeWords, replaceProblem, requestProblem, requestRefusalWords } from './versionReviewWords.ts'

const AT = '2026-12-20T10:00:00.000Z'
const decision = (by: string, outcome: ReviewDecision['outcome'] = 'approve'): ReviewDecision => ({ by, at: AT, outcome, reason: '' })
const review = (version: number, more: Partial<ReviewView> = {}): ReviewView => ({
  version, askedBy: 'ana@acme.example', askedAt: AT, note: '', publishedBy: 'ana@acme.example', inHistory: true, outcome: 'waiting',
  reviewers: [{ by: 'ben@acme.example', decision: null }, { by: 'cat@acme.example', decision: null }], decisions: [], replaced: [], mine: null, canDecide: false, canReplace: false, ...more,
})
const link = (version: number, approved: LinkReview['approved'], reviews: ReviewView[] = []): LinkReview => ({ linkMadeAt: AT, version, canRequest: false, approved, reviews })

describe('which version is approved', () => {
  it('says that none is', () => {
    expect(approvalWords(link(3, null))).toBe('No version has been approved yet. The latest is version 3.')
  })

  it('names the version, the people and the day, and says when the latest is newer', () => {
    const by = ['ben@acme.example', 'cat@acme.example']
    expect(approvalWords(link(2, { version: 2, by, at: AT }, [review(2)]))).toMatch(/^Version 2, the latest, was approved by ben@acme\.example and cat@acme\.example on .*2026\.$/)
    expect(approvalWords(link(3, { version: 2, by, at: AT }, [review(2)]))).toContain('The latest is version 3. It is newer and has not been approved.')
  })

  it('says when the approved version is no longer kept', () => {
    expect(approvalWords(link(9, { version: 2, by: ['ben@acme.example'], at: AT }, [review(2, { inHistory: false })]))).toContain('Version 2 is no longer kept')
  })
})

describe('how one review stands', () => {
  it('puts what waits for the reader first', () => {
    expect(outcomeWords(review(1, { canDecide: true, outcome: 'changes' }))).toBe('Waiting for you')
    expect(outcomeWords(review(1, { canDecide: true, mine: decision('ben@acme.example'), outcome: 'approved' }))).toBe('Approved')
  })

  it('counts the people who have not decided', () => {
    expect(outcomeWords(review(1, { reviewers: [{ by: 'ben@acme.example', decision: decision('ben@acme.example') }, { by: 'cat@acme.example', decision: null }] }))).toBe('Waiting for 1 of 2 people')
  })

  it('compares with the last approved version before it, never a newer or an unapproved one', () => {
    const all = [review(5, { outcome: 'approved' }), review(4), review(3, { outcome: 'changes' }), review(2, { outcome: 'approved' }), review(1, { outcome: 'approved' })]
    expect(approvedBefore(4, all)?.version).toBe(2)
    expect(approvedBefore(1, all)).toBeNull()
  })
})

describe('what is checked before anything is sent', () => {
  it('reads addresses however they are separated, each once', () => {
    expect(addressesIn(' Ben@acme.example, cat@acme.example;\nben@acme.example ')).toEqual(['ben@acme.example', 'cat@acme.example'])
  })

  it('refuses no one, too many, something that is not an address, and the person asking', () => {
    const people = Array.from({ length: 11 }, (_, at) => `p${at}@acme.example`)
    expect(requestProblem([], '', undefined)).toContain('at least one person')
    expect(requestProblem(people, '', undefined)).toContain('There are 11 here')
    expect(requestProblem(people.slice(1), '', undefined)).toBeNull()
    expect(requestProblem(['ben'], '', undefined)).toContain('“ben” is not an email address')
    expect(requestProblem(['ana@acme.example'], '', 'Ana@acme.example')).toContain('you cannot also be a reviewer')
    expect(requestProblem(['ben@acme.example'], 'x'.repeat(501), undefined)).toContain('500 characters')
  })

  it('takes one address in the place of a reviewer, and not the reader’s own', () => {
    expect(replaceProblem('cat@acme.example', 'ana@acme.example')).toBeNull()
    expect(replaceProblem('cat@acme.example ben@acme.example', undefined)).toBe('Write one email address.')
    expect(replaceProblem('ANA@acme.example', 'ana@acme.example')).toContain('cannot put yourself in')
    expect(replaceProblem(' ', undefined)).not.toBeNull()
  })

  it('needs a choice, and a reason only for changes', () => {
    expect(decisionProblem(null, 'Fine')).toContain('Choose whether')
    expect(decisionProblem('changes', '  ')).toBe('Say what needs to change.')
    expect(decisionProblem('approve', '')).toBeNull()
    expect(decisionProblem('approve', 'x'.repeat(1001))).toContain('1,000 characters')
  })
})

it('never says that nothing was sent where the answer was lost', () => {
  for (const wordsFor of [requestRefusalWords, decisionRefusalWords]) {
    expect(wordsFor('no-answer')).toContain('may not have been sent')
    expect(wordsFor('bad-answer')).toContain('may not have been sent')
    expect(wordsFor('setup')).toContain('Nothing was sent')
  }
})
