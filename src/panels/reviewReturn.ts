import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { ReturnAccount, ReviewReturn } from '../state/uiReview.ts'

/*
 * The way back to the review: what became of the question the review left from, worked out from the cards on screen now.
 * reviewFocus.ts lands the review; this says where, and what is said there. Nothing here asks the page anything.
 */

/** Where the review lands when it comes back, and what is said there. Nothing is said where the card is still asked as it was. */
type Landing = { landed: string | null; account: ReturnAccount | null }

/** The word the review leaves behind from a card, with what it needs to say what became of the question when it comes back. `order` is the open cards as they stand, in the order they are read. */
export function returnWordOf(question: Question, about: string, order: readonly string[]): ReviewReturn {
  return { key: presentationKey(question), question: question.question, about, askedOf: question.findings.map(findingKey), order }
}

/**
 * Where the review lands when it comes back to the card it left from, and what is said there. `open` are the open cards on
 * screen now. `other` are the cards put aside or answered: the one left from is landed on where it is if it is among them,
 * and so is a card asking its question again, but they are not questions to consider, so the landing goes to them for
 * neither the card after nor the one before.
 */
export function landingOfReturn(left: ReviewReturn, open: readonly Question[], other: readonly Question[] = []): Landing {
  const cards = [...open, ...other]
  const keys = cards.map(presentationKey)
  if (keys.includes(left.key)) return { landed: left.key, account: null }
  const again = cards.find((card) => card.findings.some((finding) => left.askedOf.includes(findingKey(finding))))
  if (again) {
    const landed = presentationKey(again)
    return { landed, account: { kind: 'changed', gone: left.key, landed } }
  }
  const cleared = (landed: string | null, stood: 'before' | 'after' | 'none'): Landing => ({
    landed,
    account: { kind: 'cleared', gone: left.key, landed, stood, question: left.question, about: left.about },
  })
  const stood = left.order.indexOf(left.key)
  // Not among the open cards when the review left, as one answered or put aside: its place among them is not known, and the first is landed on.
  if (stood === -1) return cleared(open.length === 0 ? null : presentationKey(open[0]!), 'none')
  const openKeys = open.map(presentationKey)
  const stillAsked = (key: string) => openKeys.includes(key)
  // The card that stood after it in the order read, the first of those still asked; where it was the last, the one before it.
  const after = left.order.slice(stood + 1).find(stillAsked)
  if (after !== undefined) return cleared(after, 'before')
  const before = left.order.slice(0, stood).findLast(stillAsked)
  return before === undefined ? cleared(null, 'none') : cleared(before, 'after')
}

/** Whether what is said still holds among the cards on screen now, by their keys: the question is still gone, and the card it is said in is still asked. */
export function accountStands(account: ReturnAccount, keys: readonly string[]): boolean {
  return !keys.includes(account.gone) && (account.landed === null || keys.includes(account.landed))
}

/** What is said, in the card the review lands on, or at the top of the review where there is none. */
export function accountWords(account: ReturnAccount): string {
  if (account.kind === 'changed') return 'This question is asked in other words now.'
  const gone = `no longer asked: '${account.question}' · about ${account.about}.`
  if (account.stood === 'before') return `The question before this one is ${gone}`
  if (account.stood === 'after') return `The question after this one is ${gone}`
  return `No longer asked: '${account.question}' · about ${account.about}.`
}
