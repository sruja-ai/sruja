import { useState } from 'react'
import { Dialog } from '../panels/Dialog.tsx'

/**
 * The dialog the walk of the keys asks for. It marks nothing `data-first`, so the card itself takes
 * the focus first, and its controls are the cases the travel must answer: a link, a place to write,
 * and a button held disabled at the end — which is no stop at all, however near the end it stands.
 * Builds made for that walk (`VITE_SMOKE_DIALOG=1`, which `npm run smoke:dialog` makes) hold it,
 * opened from the small button it sets on the page; any other build holds nothing.
 */
export function DialogProbe() {
  const [open, setOpen] = useState(false)
  // The button that opens the card stands while the card is up, as an opener of the app's own does:
  // the focus goes back to it when the keys close the card.
  return (
    <>
      <button type="button" id="dialog-probe-open" className="button" onClick={() => setOpen(true)}>
        The walk of the keys
      </button>
      {open && (
        <Dialog title="The walk of the keys" onClose={() => setOpen(false)}>
          <p className="dialog__text">
            The keys go round what is here: <a href="#the-walk-of-the-keys">a link to nowhere</a>, and a place to write.
          </p>
          <textarea id="dialog-probe-write" aria-label="A place to write" rows={2} />
          <div className="dialog__actions">
            <button type="button" className="button" disabled>
              Not yet
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
