import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, SyntheticEvent } from 'react'
import { IconButton } from './IconButton.tsx'
import { keepFocusInCard, tabbablesIn, whereTabGoes } from './focusTrap.ts'

export type DialogOpener = (focused: HTMLElement | null) => HTMLElement | null

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  opener?: DialogOpener
  /** Whether closing loses something besides typed text, so that a press beside the card leaves it open. */
  staysOpen?: boolean
}

const NOT_TEXT = new Set(['checkbox', 'radio', 'file', 'range', 'color'])
const isTextBox = (target: EventTarget) =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !NOT_TEXT.has(target.type))
const isBesideCard = (event: SyntheticEvent) => event.target === event.currentTarget

/**
 * Traps Tab inside the card, and gives the focus back to the opener when the keys, the Close button or a press beside the
 * card closes it. A press beside the card leaves it open once text was typed in it, so a stray one loses no work.
 */
export function Dialog({ title, onClose, children, wide = false, opener, staysOpen = false }: DialogProps) {
  const card = useRef<HTMLDivElement>(null)
  // Where the focus was before the card took it. Read in the effect, the first time it runs: by then a sheet that opened
  // the card has handed the focus on, and the card itself does not have it yet, as it does when the effect is tried a
  // second time in development.
  const before = useRef<HTMLElement | null | undefined>(undefined)
  // The Close button and a press beside the card choose nothing, so the focus goes back though a pointer was used.
  const dismissedByPointer = useRef(false)
  const pressBeganBeside = useRef(false)
  // It holds until the card closes. The box cannot say: a sheet can keep the text of one step and show another in its place.
  const wasTypedIn = useRef(false)

  useEffect(() => {
    if (before.current === undefined) {
      const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
      before.current = opener ? opener(focused) : focused
    }
    // Read here: by the time the card is gone, the ref of it has been cleared.
    const element = card.current
    const first = element?.querySelector<HTMLElement>('[data-first]')
    first?.focus()
    if (!first || document.activeElement !== first) element?.focus()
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
      if ((closedWithTheKeys || dismissedByPointer.current) && back?.isConnected && (nowhere || element?.contains(focused))) back.focus()
    }
  }, [opener])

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

  const dismiss = () => {
    dismissedByPointer.current = true
    onClose()
  }

  return (
    <div
      className="dialog"
      onInput={({ target }) => {
        if (isTextBox(target)) wasTypedIn.current = true
      }}
      onPointerDown={(event) => {
        // With a menu open in the card, the press closes the menu only.
        pressBeganBeside.current = isBesideCard(event) && !card.current?.querySelector('[role="menu"]')
      }}
      onPointerUp={(event) => {
        if (!isBesideCard(event)) pressBeganBeside.current = false
      }}
      // Escape is heard only in the card, so the focus goes there and not to the page. A box still sees that it was left.
      onMouseDown={(event) => {
        if (!isBesideCard(event)) return
        event.preventDefault()
        card.current?.focus()
      }}
      // Closing on the click, not on the press: a tap would otherwise land on what is under the card as well.
      onClick={(event) => {
        if (isBesideCard(event) && pressBeganBeside.current && !wasTypedIn.current && !staysOpen) dismiss()
      }}
    >
      <div className={wide ? 'dialog__card dialog__card--wide' : 'dialog__card'} role="dialog" aria-modal="true" aria-label={title} ref={card} tabIndex={-1} onKeyDown={onKeyDown}>
        <header className="dialog__header">
          <h2 className="dialog__title">{title}</h2>
          <IconButton label="Close" onClick={dismiss}>
            <X size={16} />
          </IconButton>
        </header>
        <div className="dialog__body">{children}</div>
      </div>
    </div>
  )
}
