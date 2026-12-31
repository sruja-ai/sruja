import { useEffect, useRef, useState } from 'react'

/** The state of a sheet that can be owned from somewhere else, so a key can open it too. */
export type PopoverControl = { open: boolean; openerId?: string | null; setOpen: (open: boolean) => void }

/**
 * A small sheet that opens under the button that owns it, and closes on Escape or a click
 * outside. Says whether it is open, and gives the element that counts as "inside".
 * A sheet opened from elsewhere, such as the help sheet, hands its state in and out instead.
 *
 * When the keys close it and its rows had the focus, the focus goes to the button that owns it:
 * the rows are gone with it, and before this it fell to the page, so the next Tab began again at
 * the top of the document. When the pointer closes it, the focus stays where the pointer put it.
 */
export function usePopover(control?: PopoverControl) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = control?.open ?? localOpen
  const setOpen = control?.setOpen ?? setLocalOpen
  const openerId = control?.openerId
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    // Read here: by the time the sheet closes, the ref of an element that is gone has been cleared.
    const owner = root.current
    // Which of the two is closing the sheet, since only the keys give the focus back.
    let closedWithTheKeys = true
    const onAnyPointerDown = () => {
      closedWithTheKeys = false
    }
    const onAnyKeyDown = () => {
      closedWithTheKeys = true
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onAnyPointerDown, true)
    document.addEventListener('keydown', onAnyKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onAnyPointerDown, true)
      document.removeEventListener('keydown', onAnyKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      // The sheet itself is already gone when this runs, and only then: in development an effect is tried twice while
      // the sheet still stands, and the focus is not to be moved then.
      const focused = document.activeElement
      // What had the focus may have been a row of the sheet: taken out of the page, it still counts as focused for a moment.
      const nowhere = focused === document.body || (focused instanceof HTMLElement && !focused.isConnected)
      if (closedWithTheKeys && owner && !owner.querySelector('.popover') && (nowhere || owner.contains(focused))) {
        const opener = openerId ? document.getElementById(openerId) : null
        const target = opener ?? owner.querySelector<HTMLButtonElement>('button')
        target?.focus()
      }
    }
  }, [open, openerId, setOpen])

  return { open, toggle: () => setOpen(!open), close: () => setOpen(false), root }
}
