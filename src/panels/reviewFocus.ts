import type { Finding } from '../rules/types.ts'
import { useUi } from '../state/ui.ts'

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
 * Asks for the review's coming back to be scheduled. Where the card it left from was put aside, its section is opened
 * first and the card is landed on in the frame after, once the section is drawn; and where something is said of the
 * question (`said`), the landing waits for that frame likewise, so the words are on the page, and heard, before the focus
 * goes on. The word of where it left is taken only once the card is landed on, so no redraw in between can call the
 * landing off. The returned call takes the frames back.
 */
export function beginReturn(
  returnKey: string | null,
  {
    said = false,
    landsOnAside,
    openAside,
    land,
    consume,
  }: {
    said?: boolean
    landsOnAside: boolean
    openAside: () => void
    land: (key: string | null) => void
    consume: () => void
  },
): () => void {
  let after = 0
  const first = requestAnimationFrame(() => {
    if (!landsOnAside && !said) {
      land(returnKey)
      consume()
      return
    }
    if (landsOnAside) openAside()
    after = requestAnimationFrame(() => {
      land(returnKey)
      consume()
    })
  })
  return () => {
    cancelAnimationFrame(first)
    if (after) cancelAnimationFrame(after)
  }
}

/**
 * Lands the review where it left from: the card known on screen by `landed` is brought into view and the focus goes
 * into it, once the frame the review is drawn in has run. Where nothing is landed on, as a change cleared every
 * question, the review goes to its top, where what is no longer asked is said, and the focus goes into the Review tab. A
 * card that is not drawn (the diagram changed under the way back) leaves the way to the first card, brought into view as
 * well; where no card is there at all, the focus goes into the review itself, so it is never left nowhere.
 */
export function restoreReview(landed: string | null) {
  requestAnimationFrame(() => {
    for (const card of landed === null ? [] : document.querySelectorAll<HTMLElement>('[data-question]')) {
      if (card.dataset.question !== landed) continue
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
  })
}

/** Navigation hints belong to the editor. Changing a finding's propertyKey changes review comparisons. */
export function openFindingProperties(finding: Finding, keyboard: boolean) {
  const hint = finding.ruleId === 'core-no-timeout' || finding.ruleId === 'core-timeout-budget' ? 'timeoutMs'
    : finding.ruleId === 'core-single-instance-service' ? 'instances' : undefined
  const key = finding.propertyKey ?? hint
  useUi.getState().setTab('properties', key)
  // The properties may not be drawn until a later frame, so the hand-off asks again until the tab stands there, and gives
  // up after a few, since a page that never draws it has nothing to put the focus in.
  const land = (left: number) => {
    const panel = document.getElementById('inspector-panel')
    if (panel?.getAttribute('aria-labelledby') !== 'tab-properties') {
      if (left > 0) requestAnimationFrame(() => land(left - 1))
      return
    }
    const group = panel.querySelector<HTMLElement>('[data-review-field]')
    if (keyboard) {
      const field = group?.querySelector<HTMLElement>(':is(input, select, textarea, [role="switch"], [role="radio"]):enabled')
      const target = field ?? document.getElementById('tab-properties')
      target?.focus({ preventScroll: true })
    }
    if (group) group.scrollIntoView({ block: 'center' })
    else panel.scrollTop = 0
  }
  requestAnimationFrame(() => land(10))
}
