import { useState } from 'react'
import { openDescribed } from '../state/examples.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * A system described in words, as a starter drawing (story 1): an outline where each deeper line is
 * the thing its line hands its work to. The kinds are guessed from the words, the review asks what
 * the drawing is missing at once, and the tidy lays it out. Nothing is drawn until Draw it is
 * pressed.
 */

/** How the outline is invited to be written, with a starter in it. */
const STARTER = ['Load balancer', '  Orders API', '    Orders DB', '    Session cache', '    Order events', '      Email provider'].join('\n')

export function DescribeSheet() {
  const open = useUi((state) => state.describing)
  if (!open) return null
  return <DescribeForm />
}

function DescribeForm() {
  const [outline, setOutline] = useState(STARTER)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  const draw = async () => {
    setWorking(true)
    try {
      await openDescribed(outline)
      useUi.getState().setDescribing(false)
    } catch (caught) {
      setTrouble(caught instanceof Error ? caught.message : String(caught))
      setWorking(false)
    }
  }

  return (
    <Dialog title="Describe your system" onClose={() => useUi.getState().setDescribing(false)}>
      <div className="describe">
        <p className="dialog__text">
          Write one thing a line, and put what it hands its work to on a deeper line. The kind of each is read from its
          name — a store, a cache, a queue, a balancer — and what cannot be told is a service. The review then asks what
          the drawing is missing.
        </p>
        <textarea
          name="outline"
          className="text-input text-area describe__outline"
          rows={9}
          aria-label="Your system, one thing a line"
          value={outline}
          onChange={(event) => setOutline(event.target.value)}
        />
        {trouble && (
          <p className="form__notice is-warning" role="status">
            {trouble}
          </p>
        )}
        <button type="button" className="button" disabled={working || outline.trim() === ''} onClick={() => void draw()}>
          {working ? 'Drawing…' : 'Draw it'}
        </button>
      </div>
    </Dialog>
  )
}
