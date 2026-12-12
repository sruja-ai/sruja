import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { IconButton } from './IconButton.tsx'

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  /** A wider card, for a choice with a preview beside it. */
  wide?: boolean
}

/**
 * A card over a dimmed page, for a choice with a few options. It takes the focus until it is
 * closed, so keys pressed in it are not taken as shortcuts for the canvas: Tab goes round its
 * controls and no further, and Escape, or a press outside it, closes it. The control marked
 * `data-first` is focused to begin with; with none, the card itself is.
 */
export function Dialog({ title, onClose, children, wide = false }: DialogProps) {
  const card = useRef<HTMLDivElement>(null)
  // The effect that uses it is set up once, so it reads the latest through here.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const first = card.current?.querySelector<HTMLElement>('[data-first]')
    if (first) first.focus()
    else card.current?.focus()

    // A press anywhere else puts the dialog away.
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !card.current?.contains(event.target)) close.current()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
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
    const controls = Array.from(card.current?.querySelectorAll<HTMLElement>('button, select, input, [tabindex]:not([tabindex="-1"])') ?? [])
    const first = controls[0]
    const last = controls.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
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
