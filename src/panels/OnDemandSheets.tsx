import { useEffect, useRef, useState } from 'react'
import type { ComponentType } from 'react'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { ON_DEMAND_SHEETS, whenIdle } from './onDemandSheets.ts'
import type { OnDemandSheet } from './onDemandSheets.ts'
import { SheetOpenerContext } from './sheetOpener.ts'

/** The sheets that are fetched after the first load, each drawn while it is open. */
export function OnDemandSheets() {
  return ON_DEMAND_SHEETS.map((sheet) => <LoadedWhenOpened key={sheet.name} sheet={sheet} />)
}

/** Draws a sheet, or a dialog that says it is loading until its code is here. When the code cannot be fetched, the sheet closes and a message says what to do. */
function LoadedWhenOpened({ sheet }: { sheet: OnDemandSheet }) {
  const open = useUi(sheet.isOpen)
  const [Sheet, setSheet] = useState<ComponentType | null>(null)
  const opener = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) opener.current = null
  }, [open])

  useEffect(() => {
    if (Sheet || (!open && !sheet.preload)) return
    let current = true
    const load = () => {
      sheet.load().then(
        (component) => {
          if (current) setSheet(() => component)
        },
        () => {
          // Nobody is waiting for a sheet fetched ahead of time. Opening it tries again.
          if (!current || !open) return
          const ui = useUi.getState()
          sheet.close(ui)
          ui.toast('error', `"${sheet.name}" could not be loaded. Check the connection, then reload the page. Your diagrams are kept in this browser.`)
        },
      )
    }
    const cancel = open ? undefined : whenIdle(load)
    if (open) load()
    return () => {
      current = false
      cancel?.()
    }
  }, [Sheet, open, sheet])

  if (!open) return null
  return (
    <SheetOpenerContext value={opener}>
      {Sheet ? (
        <Sheet />
      ) : (
        // A dialog like the sheet it stands for, so the wait takes the focus, can be dismissed and gives the focus back.
        <Dialog title={sheet.name} onClose={() => sheet.close(useUi.getState())}>
          <p className="dialog__text" role="status">Loading…</p>
        </Dialog>
      )}
    </SheetOpenerContext>
  )
}
