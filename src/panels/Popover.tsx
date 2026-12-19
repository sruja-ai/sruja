import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from './IconButton.tsx'
import type { usePopover } from './popover.ts'

type PopoverProps = {
  popover: ReturnType<typeof usePopover>
  /** What the button is called, and what the sheet is called for people who cannot see it. */
  label: string
  /** What the sheet is called instead, when its page is not what the button is called: the More sheet has several. */
  sheetName?: string
  /** The drawing on the button. */
  icon: ReactNode
  wide?: boolean
  /** What the sheet says. */
  children: ReactNode
}

/** A button, and the sheet that opens under it. */
export function Popover({ popover, label, sheetName, icon, wide = false, children }: PopoverProps) {
  return (
    <div className={popover.open ? 'popover-anchor is-open' : 'popover-anchor'} ref={popover.root}>
      <IconButton label={label} onClick={popover.toggle} hasPopup="dialog" expanded={popover.open}>
        {icon}
      </IconButton>
      {popover.open && (
        <div className={wide ? 'popover popover--wide' : 'popover'} role="dialog" aria-label={sheetName ?? label}>
          <header className="popover__header">
            <h2 className="popover__title">{sheetName ?? label}</h2>
            <IconButton label="Close" onClick={popover.close}>
              <X size={16} />
            </IconButton>
          </header>
          <div className="popover__body" key={sheetName}>{children}</div>
        </div>
      )}
    </div>
  )
}
