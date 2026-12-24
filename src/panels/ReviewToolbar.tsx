import { Download } from 'lucide-react'
import { downloadDesignNotes } from '../io/designNotes.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

/**
 * The design notes as a file. The browser takes the file to its downloads without a word of its own, so the review says
 * that they went, where the button that asked for them is.
 */
function downloadNotes(): void {
  downloadDesignNotes(useDiagram.getState().model, useDiagram.getState().packs, useDiagrams.getState().name)
  useUi.getState().toast('success', 'Design notes downloaded.')
}

/**
 * The packs that ask, with the one place their switches live, and what someone takes to the design meeting, on one line of
 * the head of the review. `asks` is whether any question is open, and `offersNotes` whether the design notes are offered.
 */
export function ReviewToolbar({ asks, offersNotes }: { asks: boolean; offersNotes: boolean }) {
  const packs = useDiagram((state) => state.packs)
  return (
    <div className="review__toolbar">
      <p className="review__packs">
        {asks && <>Questions from {packs.map((pack) => pack.name).join(', ')} · </>}
        <button
          type="button"
          className="link-button"
          onClick={() => {
            const ui = useUi.getState()
            ui.select({ nodes: [], edges: [] })
            ui.setTab('properties')
          }}
        >
          change packs
        </button>
      </p>
      {offersNotes && (
        <button
          type="button"
          className="link-button"
          title="The questions, and what was put aside and why, as a Markdown file"
          onClick={downloadNotes}
        >
          <Download size={14} aria-hidden="true" />
          Design notes
        </button>
      )}
    </div>
  )
}
