import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNarrowWindow, usePhoneWindow } from '../state/layout.ts'

/** At widths where Review floats beside the drawing, keep the mode controls in the full-width footer. */
export function BannerPosition({ children }: { children: ReactNode }) {
  const narrow = useNarrowWindow()
  const phone = usePhoneWindow()
  const foot = narrow && !phone && document.querySelector('.app__foot')
  return foot ? createPortal(children, foot) : children
}
