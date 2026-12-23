import { describe, expect, it } from 'vitest'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import type { ReturnAccount } from '../state/uiReview.ts'
import { accountStands, accountWords, landingOfReturn, returnWordOf } from './reviewReturn.ts'

const HANGS = 'What happens when the downstream hangs?'
const GENTLE = 'No timeout has been chosen for this call yet.'
const FIRM = 'A synchronous call with no timeout waits as long as the downstream takes to answer.'
const EMAIL = 'Notification service → Email provider'
const DATABASE = 'Orders API → Orders DB'

/**
 * A card of one question about one thing. The review knows a card by its words and strength and not by what it is about,
 * so two that share both are one card: a card of another question has other words.
 */
function card(form: Pick<Finding, 'targetId'> & Partial<Pick<Finding, 'ruleId' | 'severity' | 'why' | 'question'>>): Question {
  const finding: Finding = { ruleId: 'core-no-timeout', packId: 'core', severity: 'warn', question: HANGS, why: GENTLE, ...form }
  return { ...finding, findings: [finding] }
}

/** One card asking the same gentle question of several calls, as the review groups them. Its key stays while any of them is still asked. */
function asking(...targets: string[]): Question {
  const first = card({ targetId: targets[0]! })
  return { ...first, findings: targets.map((targetId) => ({ ...first.findings[0]!, targetId })) }
}

/** A question of its own about one thing, so that several stand as a card each beside the others. */
const own = (targetId: string) => card({ ruleId: 'core-single-instance-service', targetId, question: 'What happens if this instance dies?', why: `Only one instance, and no second, answers for ${targetId}.` })

/** The finding of `question` about `targetId`. */
const followedIn = (question: Question, targetId: string) => question.findings.find((finding) => finding.targetId === targetId)!
const names: Record<string, string> = { email: EMAIL, database: DATABASE }
const nameOf = (id: string) => names[id] ?? id
/** The word the review leaves behind from `question`, having followed `targetId` to the properties, with `order` as the open cards. */
const leftFrom = (question: Question, targetId: string, order: readonly Question[] = [question]) =>
  returnWordOf(question, followedIn(question, targetId), nameOf, order.map(presentationKey))
/** The cards on screen by section. */
const where = (open: readonly Question[] = [], aside: readonly Question[] = [], answered: readonly Question[] = []) => ({ open, aside, answered })
const key = presentationKey
const askingKey = (targetId: string) => `core-no-timeout:${targetId}`

describe('the word the review leaves behind from a card', () => {
  it('keeps the card, its words, the one finding the way was followed for and what it is about, and the order of the open cards', () => {
    const both = asking('email', 'database')

    expect(leftFrom(both, 'email', [both, own('n1')])).toEqual({
      key: key(both),
      question: HANGS,
      followed: { key: askingKey('email'), about: EMAIL },
      order: [key(both), key(own('n1'))],
    })
  })
})

describe('where the review lands when it comes back to the question it left from', () => {
  it('lands on the card it left from, and says nothing, where that card still asks the question followed', () => {
    const question = card({ targetId: 'email' })

    expect(landingOfReturn(leftFrom(question, 'email'), where([question, own('n1')]))).toEqual({ landed: key(question), section: 'open', account: null })
    // A card asking it of several things too, while the one followed is still among them.
    const both = asking('email', 'database')
    expect(landingOfReturn(leftFrom(both, 'email'), where([both]))).toEqual({ landed: key(both), section: 'open', account: null })
  })

  it('lands on the card that asks it again in another form, and says the question is asked in other words', () => {
    const gentle = card({ targetId: 'email' })
    const firm = card({ targetId: 'email', severity: 'high', why: FIRM })

    expect(landingOfReturn(leftFrom(gentle, 'email'), where([firm]))).toEqual({
      landed: key(firm),
      section: 'open',
      account: { kind: 'changed', followed: askingKey('email'), landed: key(firm), section: 'open' },
    })
  })

  // The review was stopped here (round 1): the card keeps its key while it goes on asking the question of another call,
  // so the question followed, asked firmly now, was passed over.
  it('lands on the card asking the question followed in another form, though the card it left keeps its key for another call', () => {
    const both = asking('email', 'database')
    const stillAsking = asking('database')
    const firm = card({ targetId: 'email', severity: 'high', why: FIRM })

    expect(landingOfReturn(leftFrom(both, 'email'), where([stillAsking, firm]))).toEqual({
      landed: key(firm),
      section: 'open',
      account: { kind: 'changed', followed: askingKey('email'), landed: key(firm), section: 'open' },
    })
  })

  it('does not take the same rule asking of another thing for the question followed asked again', () => {
    const question = card({ targetId: 'email' })
    const elsewhere = card({ targetId: 'database', why: 'Asked of another call, for another reason.' })

    const landing = landingOfReturn(leftFrom(question, 'email'), where([elsewhere]))

    expect(landing.landed).toBeNull()
    expect(landing.account).toMatchObject({ kind: 'cleared', stood: 'none' })
  })

  it('where the question followed is no longer asked and its card goes on asking it of another call, lands on that card and says so there', () => {
    const both = asking('email', 'database')
    const stillAsking = asking('database')

    expect(landingOfReturn(leftFrom(both, 'email'), where([stillAsking]))).toEqual({
      landed: key(stillAsking),
      section: 'open',
      account: { kind: 'cleared', followed: askingKey('email'), landed: key(stillAsking), section: 'open', stood: 'here', question: HANGS, about: EMAIL },
    })
  })

  it('where the question followed and its card are gone, lands on the open card that stood after it, and says what became of the one before', () => {
    const first = own('n1')
    const gone = card({ targetId: 'email' })
    const next = own('n2')
    const last = own('n3')

    expect(landingOfReturn(leftFrom(gone, 'email', [first, gone, next, last]), where([first, next, last]))).toEqual({
      landed: key(next),
      section: 'open',
      account: { kind: 'cleared', followed: askingKey('email'), landed: key(next), section: 'open', stood: 'before', question: HANGS, about: EMAIL },
    })
  })

  it('where it was the last open card, lands on the card that stood before it, and says so', () => {
    const first = own('n1')
    const gone = card({ targetId: 'email' })

    expect(landingOfReturn(leftFrom(gone, 'email', [first, gone]), where([first]))).toEqual({
      landed: key(first),
      section: 'open',
      account: { kind: 'cleared', followed: askingKey('email'), landed: key(first), section: 'open', stood: 'after', question: HANGS, about: EMAIL },
    })
  })

  it('goes on to the next card still open where the one after it is gone since', () => {
    const gone = card({ targetId: 'email' })
    const alsoGone = own('n1')
    const last = own('n2')

    expect(landingOfReturn(leftFrom(gone, 'email', [gone, alsoGone, last]), where([last])).landed).toBe(key(last))
  })

  it('lands nowhere, and says what is no longer asked, where nothing is left', () => {
    const gone = card({ targetId: 'email' })

    expect(landingOfReturn(leftFrom(gone, 'email'), where())).toEqual({
      landed: null,
      section: null,
      account: { kind: 'cleared', followed: askingKey('email'), landed: null, section: null, stood: 'none', question: HANGS, about: EMAIL },
    })
  })

  // A card that was answered or put aside was never among the open cards: where its question is gone, its place among them is not known.
  it('lands on the first open card where the card it left from was not among the open cards', () => {
    const answered = card({ targetId: 'email' })
    const first = own('n1')
    const second = own('n2')

    const landing = landingOfReturn(leftFrom(answered, 'email', []), where([first, second]))

    expect(landing.landed).toBe(key(first))
    expect(landing.account).toMatchObject({ kind: 'cleared', stood: 'none' })
  })

  // The cards after it were put aside in the meantime: they are still on screen, but not questions to consider.
  it('lands on the card that stood before it where the ones after it were put aside, and not among them', () => {
    const first = own('n1')
    const gone = card({ targetId: 'email' })
    const putAside = own('n2')
    const left = leftFrom(gone, 'email', [first, gone, putAside])

    expect(landingOfReturn(left, where([first], [putAside]))).toEqual({
      landed: key(first),
      section: 'open',
      account: { kind: 'cleared', followed: askingKey('email'), landed: key(first), section: 'open', stood: 'after', question: HANGS, about: EMAIL },
    })
  })

  // Its card is gone from the open questions, since the other call it asked of was put aside: it is not gone back to among them.
  it('does not land among the put aside where the card goes on asking the question of a call that was put aside', () => {
    const both = asking('email', 'database')
    const next = own('n2')
    const left = leftFrom(both, 'email', [both, next])

    expect(landingOfReturn(left, where([next], [asking('database')]))).toEqual({
      landed: key(next),
      section: 'open',
      account: { kind: 'cleared', followed: askingKey('email'), landed: key(next), section: 'open', stood: 'before', question: HANGS, about: EMAIL },
    })
  })

  it('lands on a card that was put aside or answered, where it still asks the question followed', () => {
    const question = card({ targetId: 'email' })

    expect(landingOfReturn(leftFrom(question, 'email'), where([], [question]))).toEqual({ landed: key(question), section: 'aside', account: null })
    expect(landingOfReturn(leftFrom(question, 'email'), where([], [], [question]))).toEqual({ landed: key(question), section: 'answered', account: null })
  })

  it('lands on a question asked again in another form among the answered, and among the put aside, and says so there', () => {
    const firm = card({ targetId: 'email', severity: 'high', why: FIRM })
    const gentle = card({ targetId: 'email' })

    expect(landingOfReturn(leftFrom(firm, 'email'), where([], [], [gentle]))).toEqual({
      landed: key(gentle),
      section: 'answered',
      account: { kind: 'changed', followed: askingKey('email'), landed: key(gentle), section: 'answered' },
    })
    expect(landingOfReturn(leftFrom(firm, 'email'), where([], [gentle]))).toEqual({
      landed: key(gentle),
      section: 'aside',
      account: { kind: 'changed', followed: askingKey('email'), landed: key(gentle), section: 'aside' },
    })
  })

  // One row of a card about several things is put aside, and the card of the same words stays open about the other: two
  // cards of one key, in two sections. The landing goes to the one asking the question followed, in the section it is in.
  it('lands on the one card of two that share their words, in the section that asks the question followed', () => {
    const firm = card({ targetId: 'email', severity: 'high', why: FIRM })
    const openTwin = card({ targetId: 'database' })
    const putAsideTwin = card({ targetId: 'email' })
    expect(presentationKey(openTwin)).toBe(presentationKey(putAsideTwin))

    // Asked firmly of the call, and followed from a card that was put aside; asked gently now, and still put aside.
    const landing = landingOfReturn(leftFrom(firm, 'email'), where([openTwin], [putAsideTwin]))
    expect(landing).toEqual({
      landed: presentationKey(putAsideTwin),
      section: 'aside',
      account: { kind: 'changed', followed: askingKey('email'), landed: presentationKey(putAsideTwin), section: 'aside' },
    })
    // Followed from the put-aside card itself, and still asked there: landed on there, in the put aside, with nothing said.
    // The review was stopped here (round 2): the match dropped its section, and the open card of the same words took the focus.
    expect(landingOfReturn(leftFrom(putAsideTwin, 'email'), where([openTwin], [putAsideTwin]))).toEqual({ landed: presentationKey(putAsideTwin), section: 'aside', account: null })
  })

  it('tells apart two cards that share a wording, by the one it lands on and by what the one that left was about', () => {
    // One rule asks the same words of two connections, at two strengths: two cards with the one question on each.
    const gentle = card({ targetId: 'email' })
    const firm = card({ targetId: 'database', severity: 'high', why: FIRM })
    const other = own('n1')
    const left = leftFrom(gentle, 'email', [gentle, firm, other])

    const landing = landingOfReturn(left, where([firm, other]))

    expect(landing.landed).toBe(key(firm))
    expect(landing.account).toEqual({ kind: 'cleared', followed: askingKey('email'), landed: key(firm), section: 'open', stood: 'before', question: HANGS, about: EMAIL })
  })
})

describe('whether what is said of the question still holds', () => {
  const firm = card({ targetId: 'email', severity: 'high', why: FIRM })
  const gentle = card({ targetId: 'email' })
  const changed = landingOfReturn(leftFrom(firm, 'email'), where([gentle])).account!
  const both = asking('email', 'database')
  const here = landingOfReturn(leftFrom(both, 'email'), where([asking('database')])).account!
  const next = own('n2')
  const aroundLanding = landingOfReturn(leftFrom(card({ targetId: 'email' }), 'email', [own('n1'), card({ targetId: 'email' }), next]), where([own('n1'), next]))
  if (aroundLanding.account?.kind !== 'cleared') throw new Error('The way back said nothing of the question.')
  const around: ReturnAccount = aroundLanding.account

  it('holds while the question is asked where the review landed, or not at all, and the card it is said in stays where it was', () => {
    expect(accountStands(changed, where([gentle]))).toBe(true)
    expect(accountStands(here, where([asking('database')]))).toBe(true)
    expect(accountStands(around, where([own('n1'), next]))).toBe(true)
    // Said at the top of the review, it holds as long as nothing asks the question.
    expect(accountStands({ ...around, landed: null, section: null }, where([next]))).toBe(true)
  })

  it('does not hold once the question is asked again as it was, as after an undo', () => {
    expect(accountStands(changed, where([firm]))).toBe(false)
    expect(accountStands(around, where([own('n1'), card({ targetId: 'email' }), next]))).toBe(false)
    expect(accountStands(here, where([both]))).toBe(false)
  })

  // A question that joined Answered or the put aside on its return is said there once: a later dismissal moves it on, and the words go with it.
  it('does not hold once the card it is said in is put aside, answered, brought back or gone', () => {
    expect(accountStands(changed, where([], [], [gentle]))).toBe(false)
    expect(accountStands(changed, where())).toBe(false)
    expect(accountStands(here, where([], [asking('database')]))).toBe(false)
    expect(accountStands(around, where([own('n1')]))).toBe(false)
  })

  // The review was stopped here (round 2): after the way back to a card that kept its key for another call, an undo or
  // putting the followed call aside leaves that card on screen with the question asked elsewhere. The words and the mark go.
  it('does not hold once the card it was said in no longer asks the question followed, though the card and the question both stay on screen', () => {
    const firm = card({ targetId: 'email', severity: 'high', why: FIRM })
    const ontoCombined = landingOfReturn(leftFrom(firm, 'email'), where([asking('email', 'database')])).account
    if (ontoCombined?.kind !== 'changed') throw new Error('The way back said nothing of the question.')

    // An undo: asked firmly again, in a card of its own, while the card it was said in goes on asking the other call.
    expect(accountStands(ontoCombined, where([asking('database'), firm]))).toBe(false)
    // The followed call put aside from that card: asked among the put aside now, in a card of the same words.
    expect(accountStands(ontoCombined, where([asking('database')], [card({ targetId: 'email' })]))).toBe(false)
  })

  it('holds for one of two cards that share their words while it stays in its section, and goes once it is brought back', () => {
    const openTwin = card({ targetId: 'database' })
    const putAsideTwin = card({ targetId: 'email' })
    const twins: ReturnAccount = { kind: 'changed', followed: askingKey('email'), landed: presentationKey(putAsideTwin), section: 'aside' }

    expect(accountStands(twins, where([openTwin], [putAsideTwin]))).toBe(true)
    // Brought back: its finding joins the open card, and the two are one again.
    expect(accountStands(twins, where([asking('email', 'database')]))).toBe(false)
  })

  it('holds, and goes, the same way for a question said among the answered', () => {
    const amongAnswered = { ...changed, section: 'answered' as const }
    expect(accountStands(amongAnswered, where([], [], [gentle]))).toBe(true)
    expect(accountStands(amongAnswered, where([], [gentle]))).toBe(false)
    expect(accountStands(amongAnswered, where([gentle]))).toBe(false)
  })
})

describe('what is said of the question the review left from', () => {
  it('says a question asked in another form is asked in other words now', () => {
    expect(accountWords({ kind: 'changed', followed: askingKey('email'), landed: 'b', section: 'open' })).toBe('This question is asked in other words now.')
  })

  it('names the question no longer asked and what it was about, and where it stood', () => {
    const cleared = { kind: 'cleared', followed: askingKey('email'), question: HANGS, about: EMAIL } as const

    expect(accountWords({ ...cleared, landed: 'b', section: 'open', stood: 'before' })).toBe(`The question before this one is no longer asked: '${HANGS}' · about ${EMAIL}.`)
    expect(accountWords({ ...cleared, landed: 'a', section: 'open', stood: 'after' })).toBe(`The question after this one is no longer asked: '${HANGS}' · about ${EMAIL}.`)
    expect(accountWords({ ...cleared, landed: null, section: null, stood: 'none' })).toBe(`No longer asked: '${HANGS}' · about ${EMAIL}.`)
    // In the card that goes on asking it of another call.
    expect(accountWords({ ...cleared, landed: 'same', section: 'open', stood: 'here' })).toBe(`No longer asked: '${HANGS}' · about ${EMAIL}.`)
  })
})
