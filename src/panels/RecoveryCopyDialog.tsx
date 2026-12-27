import { downloadBlob } from '../io/importExport.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

export function RecoveryCopyDialog() {
  const copy = useUi((state) => state.recoveryCopy)
  if (!copy) return null
  const close = () => useUi.setState({ recoveryCopy: null })
  const download = () => {
    downloadBlob(copy.blob, copy.filename)
    close()
  }
  return (
    <Dialog title="This file exceeds 5 MiB" onClose={close}>
      <p>Nothing was saved to a file. You can keep editing or download the full JSON as a recovery copy.</p>
      <p>To open the copy in Sruja, first reduce it to 5 MiB or less or split it into smaller diagrams.</p>
      <div className="dialog__actions">
        <button type="button" className="button" data-first="" onClick={close}>Keep editing</button>
        <button type="button" className="button button--primary" onClick={download}>Download recovery copy</button>
      </div>
    </Dialog>
  )
}
