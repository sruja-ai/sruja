import { useEffect, useRef, useState } from 'react'

/** The state of a sheet that can be owned from somewhere else, so a key can open it too. */
export type PopoverControl = { open: boolean; setOpen: (open: boolean) => void }

/**
 * A small sheet that opens under the button that owns it, and closes on Escape or a click
 * outside. Says whether it is open, and gives the element that counts as "inside".
 * A sheet opened from elsewhere, such as the help sheet, hands its state in and out instead.
 */
export function usePopover(control?: PopoverControl) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = control?.open ?? localOpen
  const setOpen = control?.setOpen ?? setLocalOpen
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, setOpen])

  return { open, toggle: () => setOpen(!open), close: () => setOpen(false), root }
}
