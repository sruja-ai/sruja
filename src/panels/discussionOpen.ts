import type { FeedbackAnchor, FeedbackThread } from '../io/linkFeedback.ts'
import { landAt } from '../io/startup.ts'
import { localIdOf, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { openVersionAt } from './linkOpen.ts'

/**
 * Opens the version a thread was asked on, at what it asks about. It never looks in the copy already open: a block
 * removed there, or another block given the same id, is not what the thread is about. The discussion is closed first,
 * since it would cover the toast that says why a version cannot be opened.
 */
export async function openThreadPlace(share: string, { version, anchor }: FeedbackThread): Promise<void> {
  useUi.getState().setDiscussion(false)
  try {
    await openVersionAt(share, version, undefined, () => landOnAnchor(anchor))
  } catch {
    useUi.getState().toast('error', 'Could not open that published version. Try again later.')
  }
}

/** Selects what the anchor names in the version that was just opened. */
async function landOnAnchor(anchor: FeedbackAnchor): Promise<void> {
  if (anchor.kind === 'link') return
  if (anchor.diagram !== null) {
    await landAt({ diagram: anchor.diagram })
    if (useDiagrams.getState().id !== localIdOf(anchor.diagram)) return
  }
  const ui = useUi.getState()
  const isQuestion = anchor.kind === 'question'
  const target = isQuestion ? anchor.about : anchor.kind === 'diagram' ? undefined : anchor
  if (target) {
    const { nodes, edges } = useDiagram.getState().model
    const isThere = (target.kind === 'block' ? nodes : edges).some((one) => one.id === target.id)
    if (isThere) ui.select(target.kind === 'block' ? { nodes: [target.id] } : { edges: [target.id] }, { keepTab: isQuestion, fromReview: isQuestion })
    else ui.toast('info', `That ${target.kind} is not in the version that was opened.`)
  }
  if (isQuestion) ui.setTab('review')
}
