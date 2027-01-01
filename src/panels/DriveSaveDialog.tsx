import { FolderOpen, FolderPlus, Save } from 'lucide-react'
import { useState } from 'react'
import { fileStem } from '../io/importExport.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { Dialog } from './Dialog.tsx'

/**
 * Lets the person name the file, optionally create a new folder, and save either straight to
 * My Drive or inside a chosen folder on Google Drive. Both actions run straight from the click
 * so Google's sign-in window is not blocked.
 */
export function DriveSaveDialog({ onClose }: { onClose: () => void }) {
  const diagramName = useDiagrams((state) => state.name)
  const [filename, setFilename] = useState(() => `${fileStem(diagramName)}.json`)
  const [newFolder, setNewFolder] = useState('')
  const makingFolder = newFolder.trim().length > 0

  const saveTo = (pickFolder: boolean) => {
    void useDiagrams.getState().saveRemoteAs('drive', {
      pickFolder,
      filename,
      ...(makingFolder ? { newFolder: newFolder.trim() } : {}),
    })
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
      </label>

      <label className="field">
        <span className="field__label">New folder (optional)</span>
        <input
          id="drive-save-folder"
          type="text"
          className="text-input"
          placeholder="Leave blank to save directly"
          value={newFolder}
          onChange={(event) => setNewFolder(event.target.value)}
        />
        <span className="field__hint">
          {makingFolder
            ? 'Creates this folder in My Drive, or inside a folder you choose.'
            : 'Save straight to the top of My Drive, or choose an existing folder.'}
        </span>
      </label>

      <div className="dialog__actions">
        <button type="button" className="button button--quiet" onClick={onClose}>
          Cancel
        </button>
        <span className="dialog__spacer" />
        <button type="button" className="button" onClick={() => saveTo(true)}>
          {makingFolder ? <FolderPlus size={14} aria-hidden="true" /> : <FolderOpen size={14} aria-hidden="true" />}
          {makingFolder ? 'Create inside a folder…' : 'Choose a folder…'}
        </button>
        <button type="button" className="button button--primary" data-first="" onClick={() => saveTo(false)}>
          {makingFolder ? <FolderPlus size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          {makingFolder ? 'Create in My Drive' : 'Save to My Drive'}
        </button>
      </div>
    </Dialog>
  )
}
