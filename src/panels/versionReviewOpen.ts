import type { WaitingReview } from '../io/linkReview.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { UiState } from '../state/ui.ts'
import { openVersionAt } from './linkOpen.ts'

/** The copy last opened here for a review, and the diagram as it was then. */
let openedCopy: { share: string; version: number; id: string; model: Model } | null = null

/** Whether the diagram on show is the copy opened here of this version, with nothing changed in it since. */
const isOnShow = (share: string, version: number): boolean =>
  openedCopy?.share === share && openedCopy.version === version && openedCopy.id === useDiagrams.getState().id && openedCopy.model === useDiagram.getState().model

/**
 * Opens one version of a link while the sheet that asked stays open, so that nothing is done to the diagram it replaces.
 * Closing the sheet first cancels the opening. The sheet is closed in the end also where the version was refused, since
 * it would cover the message that says why. Returns whether the version is on show.
 */
async function openFromSheet(share: string, version: number, isOpen: (ui: UiState) => boolean, close: (ui: UiState) => void): Promise<boolean> {
  let isWanted = true
  const stopWatching = useUi.subscribe((ui) => { if (!isOpen(ui)) isWanted = false })
  try {
    const id = await openVersionAt(share, version, undefined, { isWanted: () => isWanted })
    if (id !== null) openedCopy = { share, version, id, model: useDiagram.getState().model }
    return id !== null
  } catch {
    if (isWanted) useUi.getState().toast('error', 'Could not open that published version. Try again later.')
    return false
  } finally {
    stopWatching()
    if (isWanted) close(useUi.getState())
  }
}

export type ReviewAction = 'view' | 'decide' | 'discuss'

/** Opens a version from the review sheet, or only closes the sheet where that version is what stands behind it. A person who still has to decide on it is told where to do that. */
export async function openReviewedVersion(share: string, version: number, action: ReviewAction): Promise<void> {
  const wasShown = isOnShow(share, version)
  if (wasShown) useUi.getState().setVersionReview(false)
  const isShown = wasShown || (await openFromSheet(share, version, (ui) => ui.versionReview, (ui) => ui.setVersionReview(false)))
  if (!isShown) return
  if (action === 'discuss') useUi.getState().setDiscussion(true)
  if (action === 'decide') useUi.getState().toast('info', `This is version ${version}. When you are ready, choose More, then Version review, to decide.`)
}

/** Opens a version that waits for this person, from the Library, with its review in front of it. */
export async function openWaitingReview({ id, version }: WaitingReview): Promise<void> {
  const isShown = await openFromSheet(id, version, (ui) => ui.library, (ui) => ui.setLibrary(false))
  if (isShown) useUi.getState().setVersionReview(true)
}
