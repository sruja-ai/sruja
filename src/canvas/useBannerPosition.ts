import { useCallback, useRef, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { useNarrowWindow, usePhoneWindow } from '../state/layout.ts'

/** Where Review floats beside the drawing, use the full width of the footer for the active mode. */
export function useBannerPosition() {
  const narrow = useNarrowWindow()
  const phone = usePhoneWindow()
  const foot = narrow && !phone && document.querySelector('.app__foot')
  const banner = useRef<HTMLDivElement | null>(null)
  const focused = useRef(-1)

  // Moving into or out of a portal replaces the DOM. Remember the focused control
  // before removal and restore only that control, leaving focus elsewhere alone.
  const attach = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    banner.current = node
    const controls = () => [node, ...node.querySelectorAll<HTMLElement>('button, summary')]
    controls()[focused.current]?.focus({ preventScroll: true })
    return () => {
      focused.current = controls().findIndex(control => control === document.activeElement)
      banner.current = null
    }
  }, [])

  const position = (content: ReactElement) => foot ? createPortal(content, foot) : content
  return { banner, attach, position }
}
