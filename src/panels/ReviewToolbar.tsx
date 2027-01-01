import { Download } from 'lucide-react'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { openDiagramProperties } from './reviewFocus.ts'

/**
 * The design notes as a file. The browser takes the file to its downloads without a word of its own, so the review says
 * that they went, where the button that asked for them is.
 */
async function downloadNotes(): Promise<void> {
  // Keep the selected diagram even if the user switches while the exporter loads.
  const { model, packs } = useDiagram.getState()
  const { name } = useDiagrams.getState()
  const notes = await import('../io/designNotes.ts').catch(() => null)
  const offered = notes !== null && await notes.downloadDesignNotes(model, packs, name)
  useUi.getState().toast(offered ? 'success' : 'error', offered ? 'Design notes downloaded.' : 'The design notes could not be made. Reload the page and try again.')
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
        <button
          type="button"
          className="link-button"
          title={asks ? `Questions from ${packs.map(pack => pack.name).join(', ')}` : 'Change rule packs for this diagram'}
          onClick={openDiagramProperties}
        >
          Choose checks
        </button>
      </p>
      {offersNotes && (
        <button
          type="button"
          className="link-button"
          title="The questions, and what was put aside and why, as a Markdown file"
          onClick={() => void downloadNotes()}
        >
          <Download size={14} aria-hidden="true" />
          Design notes
        </button>
      )}
    </div>
  )
}
