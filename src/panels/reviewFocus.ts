import { useEffect, useMemo, useState } from 'react'
import { propertyAskedAbout } from '../packs/core/deployment.ts'
import type { Finding } from '../rules/types.ts'
import type { ReviewCards, ReviewReturn, ReviewSection } from '../state/uiReview.ts'
import { useUi } from '../state/ui.ts'
import { accountStands, landingOfReturn } from './reviewReturn.ts'

/** Where the review lands: a card, in the section it stands in, or nothing at all. A card is known by its key, which a card of the same words in another section shares: the section tells them apart. */
export type Landed = { key: string; section: ReviewSection } | null

/** The card known on screen by `key` in `section`, where it is drawn. The open cards stand in no section of their own. */
function cardIn(key: string, section: ReviewSection): HTMLElement | undefined {
  for (const card of document.querySelectorAll<HTMLElement>('[data-question]')) {
    if (card.dataset.question === key && (card.closest<HTMLElement>('[data-section]')?.dataset.section ?? 'open') === section) return card
  }
  return undefined
}

/** The newly opened panel or diagram may replace the element that started the action. */
export function focusReview() {
  // The review may have left a word of where it was: a press on a card that showed what it is about, or a way followed to
  // the properties. Coming back lands there, and not at the first card — the review's own landing takes the word, so the
  // first-card pull stands aside while a word stands, and takes it in no way.
  if (useUi.getState().reviewReturn) return
  requestAnimationFrame(() => {
    const first = document.querySelector<HTMLElement>('#inspector-panel .finding__main')
    const target = first ?? document.getElementById('tab-review')
    target?.focus()
  })
}

/**
 * Asks for the review's coming back to be scheduled: in the next frame, or one frame later where something is said of the
 * question (`said`) or the card stands in a section that is shut (`prepare` opens it), so the words and the card are on
 * the page before the focus goes on. Landing and taking the word are one step inside that frame, and the landing asks the
 * page for nothing after it, so the returned call takes back all that is still queued: a review left in the meantime
 * lands nowhere.
 */
export function beginReturn(
  landed: Landed,
  {
    said = false,
    prepare,
    land,
    consume,
  }: {
    said?: boolean
    prepare?: () => void
    land: (at: Landed) => void
    consume: () => void
  },
): () => void {
  let after = 0
  const settle = () => {
    land(landed)
    consume()
  }
  const first = requestAnimationFrame(() => {
    if (said === false && prepare === undefined) return settle()
    prepare?.()
    after = requestAnimationFrame(settle)
  })
  return () => {
    cancelAnimationFrame(first)
    if (after) cancelAnimationFrame(after)
  }
}

/**
 * Lands the review at once, to be called in the frame the review is drawn in: the card known on screen by `landed` is
 * brought into view and the focus goes into it. Where nothing is landed on, as a change cleared every question, the review
 * goes to its top, where what is no longer asked is said, and the focus goes into the Review tab. A card that is not drawn
 * (the diagram changed under the way back) leaves the way to the first card, brought into view as well; where no card is
 * there at all, the focus goes into the review itself, so it is never left nowhere.
 */
export function restoreReview(landed: Landed) {
  const card = landed === null ? undefined : cardIn(landed.key, landed.section)
  if (card) {
    card.scrollIntoView({ block: 'nearest' })
    card.querySelector<HTMLElement>('.finding__main')?.focus({ preventScroll: true })
    return
  }
  if (landed === null) {
    const panel = document.getElementById('inspector-panel')
    if (panel) panel.scrollTop = 0
    document.getElementById('tab-review')?.focus()
    return
  }
  const first = document.querySelector<HTMLElement>('.finding__main')
  if (first) {
    first.scrollIntoView({ block: 'nearest' })
    first.focus({ preventScroll: true })
    return
  }
  document.getElementById('tab-review')?.focus()
}

/**
 * The way back to the review, for the review as it is drawn. Where a word of where the review left stands, the question it
 * left is followed: the review lands on what became of it, and says so there in `reviewAccount`. The section of what was
 * put aside stands open from the first draw where the landing is in it, so the card is there to be found. What is said
 * stands while it holds and the review stays on screen, and goes when the review is left.
 *
 * `wholeSystem` says the review lists the rows of the whole system, which are another's: there the card is looked for by
 * its own key, and nothing is said.
 */
export function useReviewReturn(reviewReturn: ReviewReturn | null, wholeSystem: boolean, where: ReviewCards) {
  const [showAside, setShowAside] = useState(false)
  const landing = useMemo(
    // The rows of the whole system stand among the open questions of their diagram, in no section of their own.
    () => (reviewReturn === null ? null : wholeSystem ? { landed: reviewReturn.key, section: 'open' as const, account: null } : landingOfReturn(reviewReturn, where)),
    [reviewReturn, wholeSystem, where],
  )
  // The section of the card landed in, with or without words: among the put aside, the section stands open for it.
  const landedSection = landing === null ? null : landing.section
  const inAside = landedSection === 'aside'
  // What is said is set as the landing is scheduled, so that it is drawn in the frame the landing waits for. A put-aside
  // card is landed on in its section, which stands open for the first draw and stays open once the word is taken.
  useEffect(() => {
    // Once the word is taken the landing is over: what it said stands on until it no longer holds, or the review is left.
    if (landing === null) return
    useUi.getState().setReviewAccount(landing.account)
    if (landing.landed === null) return beginReturn(null, { land: restoreReview, consume: () => useUi.getState().setReviewReturn(null) })
    return beginReturn({ key: landing.landed, section: landedSection ?? 'open' }, {
      said: landing.account !== null,
      prepare: inAside ? () => setShowAside(true) : undefined,
      land: restoreReview,
      consume: () => useUi.getState().setReviewReturn(null),
    })
  }, [landing, landedSection, inAside])
  // What is said goes when the review is left: a way back to it starts clean.
  useEffect(() => () => useUi.getState().setReviewAccount(null), [])
  const account = useUi((state) => state.reviewAccount)
  const said = useMemo(() => (account !== null && accountStands(account, where) ? account : null), [account, where])
  return {
    said,
    // A put-aside card is landed on in its section, which stands open for it from the first draw.
    asideShown: showAside || inAside,
    toggleAside: () => setShowAside((shown) => !shown),
  }
}

/**
 * Calls `land` with the panel once the properties are drawn in it, which may take a few frames after the tab is asked for.
 * Gives up after ten frames, since a page that never draws them has nothing to put the focus in. `mayFocus` is false when the
 * person has put the focus somewhere else in the meantime: on a slow page they can be typing before the last frame comes.
 */
function whenPropertiesDrawn(land: (panel: HTMLElement, mayFocus: boolean) => void) {
  const opener = document.activeElement
  const mayFocus = () => [null, document.body, opener].includes(document.activeElement)
  const attempt = (left: number) => {
    const panel = document.getElementById('inspector-panel')
    if (panel?.getAttribute('aria-labelledby') === 'tab-properties') land(panel, mayFocus())
    else if (left > 0) requestAnimationFrame(() => attempt(left - 1))
  }
  requestAnimationFrame(() => attempt(10))
}

/**
 * Opens the properties at the field a finding asks about, or at their top where it asks about none, and focuses that field
 * or the tab: the card that was pressed goes away with the review. `takesFocus` is false for a button that stays on the page.
 */
export function openFindingProperties(finding: Finding, takesFocus = true) {
  useUi.getState().setTab('properties', propertyAskedAbout(finding))
  whenPropertiesDrawn((panel, mayFocus) => {
    const group = panel.querySelector<HTMLElement>('[data-review-field]')
    if (takesFocus && mayFocus) {
      const field = group?.querySelector<HTMLElement>(':is(input, select, textarea, [role="switch"], [role="radio"]):enabled')
      const target = field ?? document.getElementById('tab-properties')
      target?.focus({ preventScroll: true })
    }
    if (group) group.scrollIntoView({ block: 'center' })
    else panel.scrollTop = 0
  })
}

/**
 * Opens the diagram's own properties, which hold its packs, at their top, and focuses the Properties tab: the button that
 * was pressed goes away with the review.
 */
export function openDiagramProperties() {
  const ui = useUi.getState()
  ui.select({ nodes: [], edges: [] })
  ui.setTab('properties')
  whenPropertiesDrawn((panel, mayFocus) => {
    if (mayFocus) document.getElementById('tab-properties')?.focus({ preventScroll: true })
    panel.scrollTop = 0
  })
}
