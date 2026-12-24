import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { IconButton } from './IconButton.tsx'
import { keepFocusInCard, tabbablesIn, whereTabGoes } from './focusTrap.ts'

export type DialogOpener = (focused: HTMLElement | null) => HTMLElement | null

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  opener?: DialogOpener
}

/** Trap Tab inside the card and restore the opener when the keyboard closes it. */
export function Dialog({ title, onClose, children, wide = false, opener }: DialogProps) {
  const card = useRef<HTMLDivElement>(null)
  // The effect that uses it is set up once, so it reads the latest through here.
  const close = useRef(onClose)
  // Where the focus was before the card took it. Read in the effect, the first time it runs: by then a sheet that opened
  // the card has handed the focus on, and the card itself does not have it yet, as it does when the effect is tried a
  // second time in development.
  const before = useRef<HTMLElement | null | undefined>(undefined)
  // The Close button chooses nothing, so the focus goes back even when it was pressed with a pointer.
  const closedWithItsButton = useRef(false)
  useEffect(() => {
    close.current = onClose
  })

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

    // A press anywhere else puts the dialog away — except a press inside another dialog, which is
    // that dialog's own: the report of the migration stays open while its chooser is being used.
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      const ofAnother = event.target instanceof Element && event.target.closest('.dialog') !== null && event.target.closest('.dialog') !== card.current
      if (ofAnother || card.current?.contains(event.target)) return
      close.current()
    }
    // Which of the two closes the card, since only the keys give the focus back: a press has put it where it was pressed.
    let closedWithTheKeys = true
    const onAnyPointerDown = () => {
      closedWithTheKeys = false
    }
    const onAnyKeyDown = () => {
      closedWithTheKeys = true
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointerdown', onAnyPointerDown, true)
    document.addEventListener('keydown', onAnyKeyDown, true)
    return () => {
      stopKeepingFocus?.()
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerdown', onAnyPointerDown, true)
      document.removeEventListener('keydown', onAnyKeyDown, true)
      // Given back only where nothing else has the focus: a press outside the card put it where it was pressed, and
      // what had it may be gone with the choice the card was about. Where the card went, the focus
      // goes too — nothing holds it then, whatever an engine calls that: no page, the page itself,
      // or what was taken away.
      const focused = document.activeElement
      const nowhere =
        focused === null || focused === document.body || focused === document.documentElement || (focused instanceof HTMLElement && !focused.isConnected)
      const back = before.current
      if ((closedWithTheKeys || closedWithItsButton.current) && back?.isConnected && (nowhere || element?.contains(focused))) back.focus()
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

  return (
    <div className="dialog">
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
