import { describe, expect, it } from 'vitest'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import type { ReviewReturn } from '../state/uiReview.ts'
import { accountStands, accountWords, landingOfReturn, returnWordOf } from './reviewReturn.ts'

const WORDS = 'What happens when the downstream hangs?'
const GENTLE = 'No timeout has been chosen for this call yet.'
const FIRM = 'A synchronous call with no timeout waits as long as the downstream takes to answer.'

/**
 * A card of one question about one thing. The review knows a card by its words and strength and not by what it is about,
 * so two that share both are one card: a card of another question has other words.
 */
function card(form: Pick<Finding, 'targetId'> & Partial<Pick<Finding, 'ruleId' | 'severity' | 'why' | 'question'>>): Question {
  const finding: Finding = { ruleId: 'core-no-timeout', packId: 'core', severity: 'warn', question: WORDS, why: GENTLE, ...form }
  return { ...finding, findings: [finding] }
}

/** A question of its own about one thing, so that several stand as a card each beside the others. */
const own = (targetId: string) => card({ ruleId: 'core-single-instance-service', targetId, question: 'What happens if this instance dies?', why: `Only one instance, and no second, answers for ${targetId}.` })

/** The word the review left from `question`, having read `order` as the open cards. */
function leftFrom(question: Question, about: string, order: readonly Question[] = [question]): ReviewReturn {
  return {
    key: presentationKey(question),
    question: question.question,
    about,
    askedOf: question.findings.map((finding) => `${finding.ruleId}:${finding.targetId}`),
    order: order.map(presentationKey),
  }
}

const asked = 'Notification service → Email provider'

describe('where the review lands when it comes back to the card it left from', () => {
  it('lands on that card, and says nothing, where it is still asked as it was', () => {
    const question = card({ targetId: 'e1' })
    const second = own('n1')

    expect(landingOfReturn(leftFrom(question, asked, [question, second]), [question, second])).toEqual({ landed: presentationKey(question), account: null })
  })

  // core-no-timeout asks at two strengths: a timeout of 0 on purpose replaces the gentle question by the firm one.
  it('lands on the card that asks it again in another form, and says the question is asked in other words', () => {
    const gentle = card({ targetId: 'e1' })
    const firm = card({ targetId: 'e1', severity: 'high', why: FIRM })

    expect(landingOfReturn(leftFrom(gentle, asked), [firm])).toEqual({
      landed: presentationKey(firm),
      account: { kind: 'changed', gone: presentationKey(gentle), landed: presentationKey(firm) },
    })
  })

  it('does not take the same rule asking of another thing for the same question asked again', () => {
    const question = card({ targetId: 'e1' })
    const elsewhere = card({ targetId: 'e2', why: 'Asked of another call, for another reason.' })

    const landing = landingOfReturn(leftFrom(question, asked, [question]), [elsewhere])

    expect(landing.landed).toBeNull()
    expect(landing.account).toMatchObject({ kind: 'cleared' })
  })

  it('where the question is no longer asked, lands on the card that stood after it, and says what became of the one before', () => {
    const first = own('n1')
    const gone = card({ targetId: 'e1' })
    const next = own('n2')
    const last = own('n3')

    expect(landingOfReturn(leftFrom(gone, asked, [first, gone, next, last]), [first, next, last])).toEqual({
      landed: presentationKey(next),
      account: { kind: 'cleared', gone: presentationKey(gone), landed: presentationKey(next), stood: 'before', question: WORDS, about: asked },
    })
  })

  it('where it was the last, lands on the card that stood before it, and says so', () => {
    const first = own('n1')
    const gone = card({ targetId: 'e1' })

    expect(landingOfReturn(leftFrom(gone, asked, [first, gone]), [first])).toEqual({
      landed: presentationKey(first),
      account: { kind: 'cleared', gone: presentationKey(gone), landed: presentationKey(first), stood: 'after', question: WORDS, about: asked },
    })
  })

  it('goes on to the next card still asked where the one after it is gone since', () => {
    const gone = card({ targetId: 'e1' })
    const alsoGone = own('n1')
    const last = own('n2')

    expect(landingOfReturn(leftFrom(gone, asked, [gone, alsoGone, last]), [last]).landed).toBe(presentationKey(last))
  })

  it('lands nowhere, and says what is no longer asked, where nothing is left', () => {
    const gone = card({ targetId: 'e1' })

    expect(landingOfReturn(leftFrom(gone, asked), [])).toEqual({
      landed: null,
      account: { kind: 'cleared', gone: presentationKey(gone), landed: null, stood: 'none', question: WORDS, about: asked },
    })
  })

  // The cards after it were put aside in the meantime: they are still on screen, but not questions to consider.
  it('lands on the card that stood before it where the ones after it were put aside, and not among them', () => {
    const first = own('n1')
    const gone = card({ targetId: 'e1' })
    const putAside = own('n2')
    const left = leftFrom(gone, asked, [first, gone, putAside])

    expect(landingOfReturn(left, [first], [putAside])).toEqual({
      landed: presentationKey(first),
      account: { kind: 'cleared', gone: presentationKey(gone), landed: presentationKey(first), stood: 'after', question: WORDS, about: asked },
    })
  })

  it('still finds the card it left from, and a card asking again, where either was put aside', () => {
    const question = card({ targetId: 'e1' })
    const firm = card({ targetId: 'e1', severity: 'high', why: FIRM })

    expect(landingOfReturn(leftFrom(question, asked), [], [question]).landed).toBe(presentationKey(question))
    expect(landingOfReturn(leftFrom(question, asked), [], [firm])).toMatchObject({ landed: presentationKey(firm), account: { kind: 'changed' } })
  })

  // A card that was answered or put aside was never among the open cards: where it is gone, its place among them is not known.
  it('lands on the first card where the one it left from was not among the open cards', () => {
    const answered = card({ targetId: 'e1' })
    const first = own('n1')
    const second = own('n2')

    const landing = landingOfReturn(leftFrom(answered, asked, []), [first, second])

    expect(landing.landed).toBe(presentationKey(first))
    expect(landing.account).toMatchObject({ kind: 'cleared', stood: 'none' })
  })

  it('tells apart two cards that share a wording, by the one it lands on and by what the one that left was about', () => {
    // One rule asks the same words of two connections, at two strengths: two cards with the one question on each.
    const gentle = card({ targetId: 'e1' })
    const firm = card({ targetId: 'e2', severity: 'high', why: FIRM })
    const other = own('n1')
    const left = leftFrom(gentle, asked, [gentle, firm, other])

    const landing = landingOfReturn(left, [firm, other])

    expect(landing.landed).toBe(presentationKey(firm))
    expect(landing.account).toEqual({ kind: 'cleared', gone: left.key, landed: presentationKey(firm), stood: 'before', question: WORDS, about: asked })
  })
})

describe('the word the review leaves behind from a card', () => {
  it('keeps its key, its words, what it said it was about, what it is asked of, and the order of the open cards', () => {
    // A question about two connections, as the review draws one card of it.
    const question = card({ targetId: 'e1' })
    const second = own('n1')
    const both = { ...question, findings: [...question.findings, { ...question.findings[0]!, targetId: 'e2' }] }

    expect(returnWordOf(both, '2 connections', [presentationKey(both), presentationKey(second)])).toEqual({
      key: presentationKey(both),
      question: WORDS,
      about: '2 connections',
      askedOf: ['core-no-timeout:e1', 'core-no-timeout:e2'],
      order: [presentationKey(both), presentationKey(second)],
    })
  })
})

describe('whether what is said of the question still holds', () => {
  const gone = card({ targetId: 'e1' })
  const next = own('n1')
  const cleared = landingOfReturn(leftFrom(gone, asked, [gone, next]), [next]).account
  const firm = card({ targetId: 'e1', severity: 'high', why: FIRM })
  const changed = landingOfReturn(leftFrom(gone, asked), [firm]).account
  if (cleared?.kind !== 'cleared' || changed?.kind !== 'changed') throw new Error('The landing said nothing of the question.')

  it('holds while the question is still gone and the card it is said in is still asked', () => {
    expect(accountStands(cleared, [presentationKey(next)])).toBe(true)
    expect(accountStands(changed, [presentationKey(firm)])).toBe(true)
    // Said at the top of the review, it holds as long as nothing asks the question.
    expect(accountStands({ ...cleared, landed: null }, [presentationKey(next)])).toBe(true)
  })

  it('does not hold once the question is asked again, as after an undo', () => {
    expect(accountStands(cleared, [presentationKey(gone), presentationKey(next)])).toBe(false)
    expect(accountStands(changed, [presentationKey(gone), presentationKey(firm)])).toBe(false)
  })

  it('does not hold once the card it is said in is put aside or gone', () => {
    expect(accountStands(cleared, [])).toBe(false)
    expect(accountStands(changed, [])).toBe(false)
  })
})

describe('what is said of the question the review left from', () => {
  it('says a question asked in another form is asked in other words now', () => {
    expect(accountWords({ kind: 'changed', gone: 'a', landed: 'b' })).toBe('This question is asked in other words now.')
  })

  it('names the question no longer asked and what it was about, and where it stood', () => {
    const cleared = { kind: 'cleared', gone: 'a', question: WORDS, about: asked } as const

    expect(accountWords({ ...cleared, landed: 'b', stood: 'before' })).toBe(`The question before this one is no longer asked: '${WORDS}' · about ${asked}.`)
    expect(accountWords({ ...cleared, landed: 'a', stood: 'after' })).toBe(`The question after this one is no longer asked: '${WORDS}' · about ${asked}.`)
    expect(accountWords({ ...cleared, landed: null, stood: 'none' })).toBe(`No longer asked: '${WORDS}' · about ${asked}.`)
  })
})
