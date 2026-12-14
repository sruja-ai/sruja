import { FolderOpen, Save } from 'lucide-react'
import { useState } from 'react'
import { fileStem } from '../io/importExport.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { Dialog } from './Dialog.tsx'

/**
 * Lets the person name the file and choose whether to save straight to the top of My Drive
 * or pick a folder on Google Drive. Both actions run straight from the click so Google's
 * sign-in window is not blocked.
 */
export function DriveSaveDialog({ onClose }: { onClose: () => void }) {
  const diagramName = useDiagrams((state) => state.name)
  const [filename, setFilename] = useState(() => `${fileStem(diagramName)}.json`)

  const saveTo = (pickFolder: boolean) => {
    void useDiagrams.getState().saveRemoteAs('drive', { pickFolder, filename })
    onClose()
  }

  return (
    <Dialog title="Save to Google Drive" onClose={onClose}>
      <label className="field">
        <span className="field__label">File name</span>
        <input
          id="drive-save-name"
          type="text"
          className="text-input"
          value={filename}
          onChange={(event) => setFilename(event.target.value)}
        />
        <span className="field__hint">Save straight to the top of My Drive, or choose a folder you can edit.</span>
      </label>

      <div className="dialog__actions">
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <span className="dialog__spacer" />
        <button type="button" className="button" onClick={() => saveTo(true)}>
          <FolderOpen size={14} aria-hidden="true" />
          Choose a folder…
        </button>
        <button type="button" className="button button--primary" data-first="" onClick={() => saveTo(false)}>
          <Save size={14} aria-hidden="true" />
          Save to My Drive
        </button>
      </div>
    </Dialog>
  )
}
