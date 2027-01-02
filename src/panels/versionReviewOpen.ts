import type { WaitingReview } from '../io/linkReview.ts'
import type { Model } from '../model/types.ts'
import { localIdOf, useDiagrams } from '../state/diagrams.ts'
import { resumeDiagram } from '../state/overviewNavigation.ts'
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
async function openFromSheet(share: string, version: number, isOpen: (ui: UiState) => boolean, close: (ui: UiState) => void, current = () => true, diagram?: string): Promise<boolean> {
  let isWanted = true
  const stopWatching = useUi.subscribe((ui) => { if (!isOpen(ui)) isWanted = false })
  try {
    const previous = new Set(useDiagrams.getState().listing.map(item => item.id))
    const wanted = () => isWanted && current()
    const land = diagram === undefined ? undefined : async () => {
      if (!diagram || !wanted()) return
      const target = localIdOf(diagram)
      const state = useDiagrams.getState()
      if (previous.has(target) || !state.listing.some(item => item.id === target)) throw new Error('Missing diagram')
      if (state.id !== target) await state.open(target, { history: 'replace' })
      if (useDiagrams.getState().id !== target) throw new Error('Could not open diagram')
    }
    const id = await openVersionAt(share, version, undefined, { isWanted: wanted, ...(land && { land }) })
    if (id !== null) openedCopy = { share, version, id, model: useDiagram.getState().model }
    return id !== null
  } catch {
    if (isWanted && current()) useUi.getState().toast('error', 'Could not open that published version. Try again later.')
    return false
  } finally {
    stopWatching()
    if (isWanted && current()) close(useUi.getState())
  }
}

export type ReviewAction = 'view' | 'decide' | 'discuss'

/** Opens a version from the review sheet, or only closes the sheet where that version is what stands behind it. A person who still has to decide on it is told where to do that. */
export async function openReviewedVersion(share: string, version: number, action: ReviewAction): Promise<void> {
  // A card already imported its exact version. Never fetch it again by a potentially reused link name.
  const target = useUi.getState().reviewTarget
  if (target) {
    if (target.share !== share || target.version !== version || target.id !== useDiagrams.getState().id) {
      useUi.getState().setVersionReview(false)
      useUi.getState().toast('info', 'The drawing changed. Reopen the card to inspect the requested version.')
      return
    }
    openedCopy = { share, version, id: target.id, model: useDiagram.getState().model }
    resumeDiagram()
  }
  const wasShown = isOnShow(share, version)
  if (wasShown) useUi.getState().setVersionReview(false)
  const isShown = wasShown || (await openFromSheet(share, version, (ui) => ui.versionReview, (ui) => ui.setVersionReview(false)))
  if (!isShown) return
  if (action === 'discuss') useUi.getState().setDiscussion(true)
  if (action === 'decide') useUi.getState().toast('info', `This is version ${version}. When you are ready, choose More, then Version review, to decide.`)
}

/** Open the version a portfolio row describes, even when the local working copy has diverged. */
export function openScannedVersion(id: string, version: number, current: () => boolean, diagram?: string) {
  return openFromSheet(id, version, (ui) => ui.library, (ui) => ui.setLibrary(false), current, diagram)
}

/** Opens a version that waits for this person, from the Library, with its review in front of it. */
export async function openWaitingReview({ id, version }: Pick<WaitingReview, 'id' | 'version'>, current = () => true): Promise<void> {
  const isShown = await openScannedVersion(id, version, current)
  if (isShown) useUi.getState().setVersionReview(true)
}

/** Opens a version that waits for this person, from the inbox, with its review in front of it. The inbox is closed in the end like any sheet that asked. */
export async function openInboxReview({ id, version }: Pick<WaitingReview, 'id' | 'version'>): Promise<void> {
  const isShown = await openFromSheet(id, version, (ui) => ui.inbox, (ui) => ui.setInbox(false))
  if (isShown) useUi.getState().setVersionReview(true)
}
