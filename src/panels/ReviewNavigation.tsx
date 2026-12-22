import { useLayoutEffect, useRef, useState } from 'react'
import { useNarrowWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'
import { focusReview } from './reviewFocus.ts'
import './review-navigation.css'

function goToReview() {
  useUi.getState().showReview()
  focusReview()
}

export function SkipNavigation() {
  const narrow = useNarrowWindow()
  const canvas = () => {
    const ui = useUi.getState()
    if (narrow && ui.panelOpen) ui.togglePanel()
    if (narrow && ui.paletteOpen) ui.togglePalette()
    requestAnimationFrame(() => {
      const start = document.querySelector<HTMLElement>('.canvas-empty__actions button:enabled')
      const target = start ?? document.querySelector<HTMLElement>('.app__canvas')
      target?.focus()
    })
  }

  return (
    <nav className="skip-navigation" aria-label="Skip to">
      <button className="button" type="button" onClick={canvas}>Skip to canvas</button>
      <button className="button" type="button" onClick={goToReview}>Skip to review</button>
    </nav>
  )
}

export function BackToReview() {
  return <button type="button" className="link-button" onClick={goToReview}>Back to review</button>
}

/** The way back to the review, standing once at the top of the properties a finding opened, over the fields as they scroll. */
export function ReviewReturn() {
  return (
    <div className="review-return">
      <BackToReview />
    </div>
  )
}

/**
 * The way back for the keyboard: in the order of the fields, right after the one the finding opened, where it always was, and
 * out of sight until it is reached. The bar above is for the pointer and the eye.
 */
export function BackToReviewSkip() {
  return (
    <span className="review-return-skip">
      <BackToReview />
    </span>
  )
}

/** WebKit skips scroll containers in the tab order unless explicitly focusable. */
export function ReviewBlockName({ name }: { name: string }) {
  const ref = useRef<HTMLElement>(null)
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setOverflow(el.scrollHeight > el.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [name])

  return <strong ref={ref} className="review-block-name" tabIndex={overflow ? 0 : undefined}>{name}</strong>
}
