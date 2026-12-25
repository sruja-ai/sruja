import { downloadDiagram } from '../io/importExport.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { staleTabWords } from './staleTabWords.ts'

/**
 * What is said when another tab has saved the diagram this one is working on: this tab holds its
 * version apart, and the card offers the two ways past it. Downloading keeps what is drawn here as
 * a file, read at the press, and reloading goes on from what the other tab kept — safe, since this
 * tab writes nothing while it has fallen behind. Putting the card away keeps the words on show as a
 * message, because the tab goes on holding its version apart until the page is reloaded.
 */
export function StaleTabDialog() {
  const staleTab = useUi((state) => state.staleTab)
  if (!staleTab) return null
  const close = () => {
    useUi.getState().setStaleTab(null)
    useUi.getState().toast('error', staleTabWords(staleTab.name, staleTab.deleted), {
      action: { label: 'Download it', run: () => downloadDiagram(useDiagram.getState().model, useDiagrams.getState().name) },
      // About another tab and not about a diagram: opening another diagram does not take it away.
      stays: true,
    })
  }
  const download = () => {
    // The name on this tab's screen: one typed here and not stored is kept nowhere else.
    downloadDiagram(useDiagram.getState().model, useDiagrams.getState().name)
    close()
  }
  return (
    <Dialog title="This diagram changed in another tab" onClose={close}>
      <p className="dialog__text">{staleTabWords(staleTab.name, staleTab.deleted)}</p>
      <div className="dialog__actions">
        <button type="button" className="button" data-first onClick={download}>
          Download it
        </button>
        <button type="button" className="button button--danger" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    </Dialog>
  )
}
