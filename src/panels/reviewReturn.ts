import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Finding } from '../rules/types.ts'
import type { ReturnAccount, ReviewCards, ReviewReturn, ReviewSection } from '../state/uiReview.ts'

/*
 * The way back to the review: what became of the question the review left from, worked out from the cards on screen now.
 * reviewFocus.ts lands the review; this says where, and what is said there. Nothing here asks the page anything.
 */

const SECTIONS: readonly ReviewSection[] = ['open', 'aside', 'answered']

/** Where the review lands when it comes back, and what is said there. Nothing is said where the card is still asked as it was. */
type Landing = { landed: string | null; account: ReturnAccount | null }

/** Whether `card` asks the finding known by `key`. */
const asks = (card: Question, key: string): boolean => card.findings.some((finding) => findingKey(finding) === key)

/**
 * The section of a card known on screen by `key`, the open questions first, or null where none is drawn. Where two cards
 * share their words, this is the one that stands first: the section of a landing is read from the card it lands on.
 */
export function sectionOfCard(key: string, where: ReviewCards): ReviewSection | null {
  return SECTIONS.find((section) => where[section].some((card) => presentationKey(card) === key)) ?? null
}

/** Whether a card known on screen by `key` is drawn in `section`: a card of the same words in another section is another card. */
const drawnIn = (section: ReviewSection, key: string, where: ReviewCards): boolean =>
  where[section].some((own) => presentationKey(own) === key)

/** The first section, of the open questions first, with a card that is known on screen by `key` and asks the finding `followed`. */
function askingIn(key: string, followed: string, where: ReviewCards): { section: ReviewSection; card: Question } | undefined {
  for (const section of SECTIONS) {
    const card = where[section].find((own) => presentationKey(own) === key && asks(own, followed))
    if (card) return { section, card }
  }
  return undefined
}

/** The first section, of the open questions first, with a card asking the finding `followed`. */
function sectionAsking(followed: string, where: ReviewCards): { section: ReviewSection; card: Question } | undefined {
  for (const section of SECTIONS) {
    const card = where[section].find((own) => asks(own, followed))
    if (card) return { section, card }
  }
  return undefined
}

/** The word the review leaves behind from a card, having followed `followed` to the properties. `order` is the open cards as they stand, in the order they are read. */
export function returnWordOf(question: Question, followed: Finding, nameOf: (id: string) => string, order: readonly string[]): ReviewReturn {
  return { key: presentationKey(question), question: question.question, followed: { key: findingKey(followed), about: nameOf(followed.targetId) }, order }
}

/**
 * Where the review lands when it comes back to the question it left from, and what is said there. The question is the
 * finding the way was followed for, not its card: a card may go on asking its question of other things.
 *
 * The card it left from is landed on, with nothing said, where that card still asks the question. Where the question is
 * asked again in another form, the card asking it now is landed on, and that is said. Where it is no longer asked, that
 * is said too: in its own card where that goes on asking it of another thing; otherwise beside the open card that stood
 * after it in the order read, or the one before it where it was the last. A card put aside or answered is landed on where
 * it is, but is not a question to consider, so the way to the card after or before goes to the open cards alone.
 */
export function landingOfReturn(left: ReviewReturn, where: ReviewCards): Landing {
  const asItWas = askingIn(left.key, left.followed.key, where)
  if (asItWas) return { landed: presentationKey(asItWas.card), account: null }
  const again = sectionAsking(left.followed.key, where)
  if (again) {
    const landed = presentationKey(again.card)
    return { landed, account: { kind: 'changed', followed: left.followed.key, landed, section: again.section } }
  }
  const cleared = (landed: string | null, stood: 'before' | 'after' | 'here' | 'none', section: ReviewSection | null): Landing => ({
    landed,
    account: { kind: 'cleared', followed: left.followed.key, landed, section, stood, question: left.question, about: left.followed.about },
  })
  // The card goes on asking the question of another call, and is still a question to consider: the words stand in it.
  if (where.open.some((card) => presentationKey(card) === left.key)) return cleared(left.key, 'here', 'open')
  const stood = left.order.indexOf(left.key)
  const openKeys = where.open.map(presentationKey)
  // Not among the open cards when the review left, as one answered or put aside: its place among them is not known, and the first is landed on.
  if (stood === -1) return openKeys[0] === undefined ? cleared(null, 'none', null) : cleared(openKeys[0], 'none', 'open')
  // The card that stood after it in the order read, the first of those still open; where it was the last, the one before it.
  const after = left.order.slice(stood + 1).find((key) => openKeys.includes(key))
  if (after !== undefined) return cleared(after, 'before', 'open')
  const before = left.order.slice(0, stood).findLast((key) => openKeys.includes(key))
  return before === undefined ? cleared(null, 'none', null) : cleared(before, 'after', 'open')
}

/**
 * Whether what is said still holds. A question asked again in another form holds while it is asked in the card the review
 * landed on; a question no longer asked holds while nothing asks it. Either goes once that card moves to another section
 * (put aside, answered or brought back) or leaves, or once the question is asked again as it was, as after an undo.
 */
export function accountStands(account: ReturnAccount, where: ReviewCards): boolean {
  if (account.landed !== null && account.section !== null && !drawnIn(account.section, account.landed, where)) return false
  const asked = SECTIONS.some((section) => where[section].some((card) => asks(card, account.followed)))
  return account.kind === 'changed' ? asked : !asked
}

/** What is said, in the card the review lands on, or at the top of the review where there is none. */
export function accountWords(account: ReturnAccount): string {
  if (account.kind === 'changed') return 'This question is asked in other words now.'
  const gone = `no longer asked: '${account.question}' · about ${account.about}.`
  if (account.stood === 'before') return `The question before this one is ${gone}`
  if (account.stood === 'after') return `The question after this one is ${gone}`
  return `No longer asked: '${account.question}' · about ${account.about}.`
}
