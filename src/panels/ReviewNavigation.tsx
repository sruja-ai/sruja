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
