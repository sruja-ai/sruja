import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from './IconButton.tsx'
import type { usePopover } from './popover.ts'
import { useScrollCue } from './scrollCue.ts'

type PopoverProps = {
  popover: ReturnType<typeof usePopover>
  /** What the button is called, and what the sheet is called for people who cannot see it. */
  label: string
  /** What the sheet is called instead, when its page is not what the button is called: the More sheet has several. */
  sheetName?: string
  /** The drawing on the button. */
  icon: ReactNode
  wide?: boolean
  /** An extra class for the button and its sheet together. */
  className?: string
  /** What the sheet says. */
  children: ReactNode
}

/** A button, and the sheet that opens under it. */
export function Popover({ popover, label, sheetName, icon, wide = false, className, children }: PopoverProps) {
  return (
    <div className={['popover-anchor', popover.open && 'is-open', className].filter(Boolean).join(' ')} ref={popover.root}>
      <IconButton label={label} onClick={popover.toggle} hasPopup="dialog" expanded={popover.open}>
        {icon}
      </IconButton>
      {popover.open && (
        <div className={wide ? 'popover popover--wide' : 'popover'} role="dialog" aria-label={sheetName ?? label} tabIndex={-1}>
          <header className="popover__header">
            <h2 className="popover__title">{sheetName ?? label}</h2>
            <IconButton label="Close" onClick={popover.close}>
              <X size={16} />
            </IconButton>
          </header>
          <PopoverBody key={sheetName}>{children}</PopoverBody>
        </div>
      )}
    </div>
  )
}

/** What the sheet says, scrolling under its title. A component of its own, so that each page is measured when it opens. */
function PopoverBody({ children }: { children: ReactNode }) {
  const cue = useScrollCue<HTMLDivElement>()
  return (
    <div className={`popover__scroll ${cue.className}`}>
      <div className="popover__body" ref={cue.ref}>
        {children}
      </div>
    </div>
  )
}
