import { X } from 'lucide-react'
import { useContext, useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { fieldLeftUntold } from '../canvas/focusedItem.ts'
import { IconButton } from './IconButton.tsx'
import { keepFocusInCard, tabbablesIn, whereTabGoes } from './focusTrap.ts'
import { focusBefore, SheetOpenerContext } from './sheetOpener.ts'

export type DialogOpener = (focused: HTMLElement | null) => HTMLElement | null

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  opener?: DialogOpener
}

/**
 * Traps Tab inside the card, and gives the focus back to the opener when the keys or the Close button closes it. A press
 * beside the card never closes it: only the sheet knows what closing would lose.
 */
export function Dialog({ title, onClose, children, wide = false, opener }: DialogProps) {
  const card = useRef<HTMLDivElement>(null)
  const sheetOpener = useContext(SheetOpenerContext)
  // Where the focus was before the card took it. Read in the effect, the first time it runs: by then a sheet that opened
  // the card has handed the focus on, and the card itself does not have it yet, as it does when the effect is tried a
  // second time in development.
  const before = useRef<HTMLElement | null | undefined>(undefined)
  // The Close button chooses nothing, so the focus goes back even when it was pressed with a pointer.
  const closedWithItsButton = useRef(false)
  // A box the card took the focus from without the browser telling it, so it is still open and waits for it.
  const untold = useRef<Element | null>(null)

  useEffect(() => {
    if (before.current === undefined) {
      const focused = focusBefore(card.current, sheetOpener)
      before.current = opener ? opener(focused) : focused
    }
    // Read here: by the time the card is gone, the ref of it has been cleared.
    const element = card.current
    const first = element?.querySelector<HTMLElement>('[data-first]')
    untold.current =
      fieldLeftUntold(() => {
        first?.focus()
        if (!first || document.activeElement !== first) element?.focus()
      }) ?? untold.current
    const stopKeepingFocus = element ? keepFocusInCard(element) : undefined

    // Whether the keys close the card: a press on a choice in it leaves the focus to that choice.
    let closedWithTheKeys = true
    const onAnyPointerDown = () => {
      closedWithTheKeys = false
    }
    const onAnyKeyDown = () => {
      closedWithTheKeys = true
    }
    document.addEventListener('pointerdown', onAnyPointerDown, true)
    document.addEventListener('keydown', onAnyKeyDown, true)
    return () => {
      stopKeepingFocus?.()
      document.removeEventListener('pointerdown', onAnyPointerDown, true)
      document.removeEventListener('keydown', onAnyKeyDown, true)
      // Given back only where nothing else has the focus: what had it may be gone with the choice the card was about.
      // Where the card went, the focus goes too — nothing holds it then, whatever an engine calls that: no page, the
      // page itself, or what was taken away.
      const focused = document.activeElement
      const nowhere =
        focused === null || focused === document.body || focused === document.documentElement || (focused instanceof HTMLElement && !focused.isConnected)
      const back = before.current
      // Whatever closed the card, a box still waiting gets the focus, or the next key would go to the page.
      const isGivenBack = closedWithTheKeys || closedWithItsButton.current || back === untold.current
      if (isGivenBack && back?.isConnected && (nowhere || element?.contains(focused))) back.focus()
    }
  }, [opener, sheetOpener])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    // The canvas leaves Escape alone while a dialog is open, so the dialog closes itself.
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const element = event.currentTarget
    const stops = tabbablesIn(element, event.shiftKey)
    const target = whereTabGoes(stops, event.shiftKey, document.activeElement) ?? element
    event.preventDefault()
    target.focus()
  }

  return (
    <div
      className="dialog"
      // Escape and Tab are heard only in the card, so a press beside it moves the focus there and not to the page.
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        card.current?.focus()
      }}
    >
      <div className={wide ? 'dialog__card dialog__card--wide' : 'dialog__card'} role="dialog" aria-modal="true" aria-label={title} ref={card} tabIndex={-1} onKeyDown={onKeyDown}>
        <header className="dialog__header">
          <h2 className="dialog__title">{title}</h2>
          <IconButton
            label="Close"
            onClick={() => {
              closedWithItsButton.current = true
              onClose()
            }}
          >
            <X size={16} />
          </IconButton>
        </header>
        <div className="dialog__body">{children}</div>
      </div>
    </div>
  )
}
