import { useState } from 'react'
import { MAX_RESOURCE_FILE_BYTES } from '../io/fileSize.ts'

type Selection =
  | { kind: 'reading'; file: string }
  | { kind: 'ready'; file: string; text: string }
  | { kind: 'error'; message: string; detail?: string }

/** Only a successful read of the latest selection can supply a drawing. */
export function useDeploymentFile() {
  const [selection, setSelection] = useState<Selection | null>(null)

  async function choose(file: File) {
    if (file.size > MAX_RESOURCE_FILE_BYTES) {
      setSelection({ kind: 'error', message: `"${file.name}" is larger than 5 MiB.`, detail: 'Open a smaller file.' })
      return
    }
    const reading = { kind: 'reading', file: file.name } as const
    setSelection(reading)
    let result: Selection
    try {
      const text = await file.text()
      result = text.trim()
        ? { kind: 'ready', file: file.name, text }
        : { kind: 'error', message: `"${file.name}" is empty. Choose another file.` }
    } catch {
      result = { kind: 'error', message: `"${file.name}" could not be read in this browser.` }
    }
    // The same filename may have been chosen twice or the person may have left the tab.
    setSelection(current => current === reading ? result : current)
  }

  const ready = selection?.kind === 'ready' ? selection : null
  return {
    choose,
    leave: () => setSelection(current => current?.kind === 'ready' ? current : null),
    file: ready?.file ?? '',
    text: ready?.text ?? '',
    suggestedName: ready?.file.replace(/\.[^.]+$/, ''),
    reading: selection?.kind === 'reading' ? selection.file : undefined,
    error: selection?.kind === 'error' ? selection : null,
  }
}
