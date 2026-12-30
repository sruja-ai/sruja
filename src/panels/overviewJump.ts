import { rememberCurrentVisit, useDiagrams } from '../state/diagrams.ts'
import { compactReviewWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'
import type { StoredDiagram } from '../io/storage.ts'

/*
 * Following a question from the overview's Review tab to where it was asked: the diagram that
 * holds the block or connection, with it picked and the review open at the question.
 */

/** Lands on the diagram, picks the very block or connection, and prepares the review at its question. On a compact
    window a pointer press leaves the full-height drawer closed so the highlighted diagram stays visible; keyboard
    activation keeps the drawer open and focuses the question card. */
export async function jumpTo(
  diagramId: string,
  targetId: string,
  key: string,
  members: readonly StoredDiagram[],
  pressedByPointer = true,
): Promise<void> {
  await useDiagrams.getState().open(diagramId)
  if (useDiagrams.getState().id !== diagramId) return
  const model = members.find((one) => one.id === diagramId)?.model
  const isNode = model?.nodes.some((node) => node.id === targetId) ?? false
  const compact = compactReviewWindow()
  const openPanel = !(compact && pressedByPointer)
  const byKeys = compact && !pressedByPointer
  useUi.getState().showQuestions(isNode ? { node: targetId } : { edge: targetId }, [key], byKeys, { openPanel })
  // The landing wrote its entry before the selection and panel above were applied; stand the
  // settled screen in its place, so Back and Forward reopen this question, not a bare diagram.
  rememberCurrentVisit()
}
