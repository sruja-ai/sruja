import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { IconButton } from './IconButton.tsx'
import { tabbablesIn, whereTabGoes } from './focusTrap.ts'

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  /** A wider card, for a choice with a preview beside it. */
  wide?: boolean
}

/**
 * A card over a dimmed page, for a choice with a few options. It takes the focus until it is
 * closed, so keys pressed in it are not taken as shortcuts for the canvas: Tab goes round what the
 * keys can reach and no further — what is held disabled, marked out of the order, inert or not on
 * show is no stop at all — and Escape, or a press outside it, closes it. The control marked
 * `data-first` is focused to begin with; with none, the card itself is, and the Tab answers to it
 * there as anywhere. When the keys close it and nothing else has the focus, the focus goes back to
 * where it was before the card took it; when a press closes it, the focus stays where the press put
 * it.
 */
export function Dialog({ title, onClose, children, wide = false }: DialogProps) {
  const card = useRef<HTMLDivElement>(null)
  // The effect that uses it is set up once, so it reads the latest through here.
  const close = useRef(onClose)
  // Where the focus was before the card took it. Read in the effect, the first time it runs: by then a sheet that opened
  // the card has handed the focus on, and the card itself does not have it yet, as it does when the effect is tried a
  // second time in development.
  const before = useRef<HTMLElement | null | undefined>(undefined)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    if (before.current === undefined) before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // Read here: by the time the card is gone, the ref of it has been cleared.
    const element = card.current
    const first = card.current?.querySelector<HTMLElement>('[data-first]')
    if (first) first.focus()
    else card.current?.focus()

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
      if (closedWithTheKeys && back?.isConnected && (nowhere || element?.contains(focused))) back.focus()
    }
  }, [])

  const onKeyDown = (event: ReactKeyboardEvent) => {
    event.stopPropagation()
    // The canvas leaves Escape alone while a dialog is open, so the dialog closes itself.
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    // The keys go round the card and no further: the next stop is chosen here, and the browser's own
    // going is always held back — where the card holds no stop at all, the focus stays where it is.
    const target = whereTabGoes(tabbablesIn(card.current), event.shiftKey, document.activeElement)
    event.preventDefault()
    target?.focus()
  }

  return (
    <div className="dialog">
      <div className={wide ? 'dialog__card dialog__card--wide' : 'dialog__card'} role="dialog" aria-modal="true" aria-label={title} ref={card} tabIndex={-1} onKeyDown={onKeyDown}>
        <header className="dialog__header">
          <h2 className="dialog__title">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </header>
        {children}
      </div>
    </div>
  )
}
