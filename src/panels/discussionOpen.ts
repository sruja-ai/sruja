import type { FeedbackAnchor, FeedbackThread } from '../io/linkFeedback.ts'
import { landAt } from '../io/landAt.ts'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { markOverviewLanding } from '../state/overviewNavigation.ts'
import { previewJourney } from '../state/diagramNav.ts'
import { localIdOf, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { openVersionAt } from './linkOpen.ts'

/**
 * Opens the version a thread was asked on, at what it asks about. It never looks in the copy already open: a block
 * removed there, or another block given the same id, is not what the thread is about. The discussion stays open
 * until the version is on show, so that nothing is picked in the diagram it replaces. Closing it first cancels the opening.
 */
export async function openThreadPlace(share: string, { version, anchor }: FeedbackThread): Promise<void> {
  let isWanted = true
  const stopWatching = useUi.subscribe((ui) => { if (!ui.discussion) isWanted = false })
  try {
    await openVersionAt(share, version, undefined, { land: () => landOnAnchor(anchor), isWanted: () => isWanted })
  } catch {
    if (isWanted) useUi.getState().toast('error', 'Could not open that published version. Try again later.')
  } finally {
    stopWatching()
    // Also where the version was refused: the discussion would cover the toast that says why.
    if (isWanted) {
      useUi.getState().setDiscussion(false)
      // A discussion opened from the Library would otherwise go back to it, over the version.
      useUi.getState().setLibrary(false)
    }
  }
}

/** Selects what the anchor names in the version that was just opened. */
async function landOnAnchor(anchor: FeedbackAnchor): Promise<void> {
  if (anchor.kind !== 'link' && anchor.diagram !== null) {
    await landAt({ diagram: anchor.diagram })
    if (useDiagrams.getState().id !== localIdOf(anchor.diagram)) return
  }
  const ui = useUi.getState()
  if (anchor.kind === 'link' || anchor.kind === 'diagram') {
    if (!anchor.scenario) return
    const { flow, step } = anchor.scenario
    const model = useDiagram.getState().model
    const found = flowsOf(model).find((one) => one.id === flow)
    if (!found || (step && !stepsOf(model, found).some((one) => one.id === step))) {
      ui.toast('info', 'That scenario or step could not be shown in this version.')
      return
    }
    // This explicit destination wins over the phone's first fit, which runs after the canvas mounts.
    markOverviewLanding(useDiagrams.getState().id)
    ui.setOverview(false)
    previewJourney(useDiagrams.getState().id, flow, { stepId: step })
    return
  }
  const isQuestion = anchor.kind === 'question'
  const target = isQuestion ? anchor.about : anchor
  if (target) {
    const { nodes, edges } = useDiagram.getState().model
    const isThere = (target.kind === 'block' ? nodes : edges).some((one) => one.id === target.id)
    if (isThere) ui.select(target.kind === 'block' ? { nodes: [target.id] } : { edges: [target.id] }, { keepTab: isQuestion, fromReview: isQuestion })
    else ui.toast('info', `That ${target.kind} is not in the version that was opened.`)
  }
  if (isQuestion) ui.setTab('review')
}
