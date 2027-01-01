import { forgetFile } from '../io/files/links.ts'
import { forgetShare } from '../io/shareRecords.ts'
import type { StorageLike } from '../io/storage.ts'
import { forgetFileWrite } from './fileWrites.ts'
import { useUi } from './ui.ts'

/*
 * What this browser lets go of when kept diagrams go: a recording that runs through them ends, and what it
 * remembered of their shares, files and confirmed writes is forgotten. The shares and files themselves stay
 * where they are.
 */

/** Ends a recording that lives in one of the diagrams or runs through one. Nothing changes where none is on, or none touches them. */
export function endRecordingOver(diagrams: readonly string[]): void {
  const recorder = useUi.getState()
  const context = recorder.recordingContext
  if (
    recorder.recording &&
    context &&
    diagrams.some((id) => context.homeId === id || context.stack.some((visit) => visit.diagramId === id))
  ) {
    recorder.setRecording(false)
    recorder.setStep(null)
  }
}

/** Forgets this browser's share, file and file-write records of the diagrams. The shares and files themselves stay where they are. */
export function forgetKeptOf(diagrams: readonly string[], storage: StorageLike): void {
  for (const id of diagrams) {
    forgetShare(id, storage)
    forgetFile(id, storage)
    forgetFileWrite(id, storage)
  }
}
