/*
 * The order the changes came in, across the diagrams' own histories and the structural steps. Every
 * change is given the next number, and the numbers say which history is the newer — the one that
 * taking a step back answers. A diagram's own numbers stand beside its history: one for the change
 * still undoable, one for the change undone and redoable. This module holds nothing else, so the
 * store and the structural steps can both hold it without holding each other.
 */

let counter = 0
/** Per diagram: the number of every change still undoable, the newest last. */
const undoSeqs = new Map<string, number[]>()
/** Per diagram: the number of every change undone and redoable, the newest last. */
const redoSeqs = new Map<string, number[]>()
/** Per diagram: the number of the last change it ever had, undoable or not. */
const lastTouch = new Map<string, number>()
/** What a content change does to the steps that could be done again: it forgets them. */
let forgetRedoable: (() => void) | null = null

/** The next number, never given twice. */
export function nextSeq(): number {
  return ++counter
}

/** Asked once by the structural steps: a content change forgets what could be done again. */
export function onContentChange(asked: () => void): void {
  forgetRedoable = asked
}

/** A change to a diagram was kept in its history: it is the newest thing, and nothing is redoable past it. */
export function noteContentChange(diagramId: string): void {
  const seq = ++counter
  undoSeqs.set(diagramId, [...(undoSeqs.get(diagramId) ?? []), seq])
  redoSeqs.set(diagramId, [])
  lastTouch.set(diagramId, seq)
  forgetRedoable?.()
}

/** The number of the last change the diagram ever had, or 0 when it never had one. A zoom-in's step back reads this, so a child that has been drawn in stays even after the drawing itself is taken back. */
export function lastTouchSeq(diagramId: string): number {
  return lastTouch.get(diagramId) ?? 0
}

/** The number of the change a step back would take, or 0 when the diagram has none. */
export function lastContentSeq(diagramId: string): number {
  return undoSeqs.get(diagramId)?.at(-1) ?? 0
}

/** The number of the change a step forward would make again, or 0 when there is none. */
export function nextRedoSeq(diagramId: string): number {
  return redoSeqs.get(diagramId)?.at(-1) ?? 0
}

/** A plain content undo: the change went from undoable to redoable. */
export function contentWentBack(diagramId: string): void {
  const undoable = undoSeqs.get(diagramId)
  const seq = undoable?.pop()
  if (seq === undefined) return
  redoSeqs.set(diagramId, [...(redoSeqs.get(diagramId) ?? []), seq])
}

/** A plain content redo: the change came back from redoable to undoable. */
export function contentWentForward(diagramId: string): void {
  const redoable = redoSeqs.get(diagramId)
  const seq = redoable?.pop()
  if (seq === undefined) return
  undoSeqs.set(diagramId, [...(undoSeqs.get(diagramId) ?? []), seq])
}

/** A structural step took a content entry onto itself: its number is held, not redoable on its own. */
export function takeBackRedoSeq(diagramId: string): number | undefined {
  const redoable = redoSeqs.get(diagramId)
  const seq = redoable?.pop()
  if (redoable !== undefined) redoSeqs.set(diagramId, redoable)
  return seq
}

/** The compound step is undone: its content entry is undoable again, on the step's word. */
export function holdContentSeq(diagramId: string, seq: number): void {
  undoSeqs.set(diagramId, [...(undoSeqs.get(diagramId) ?? []), seq])
}

/** The compound step is made again: its content entry leaves the undoable pile. */
export function releaseContentSeq(diagramId: string): void {
  const undoable = undoSeqs.get(diagramId)
  undoable?.pop()
  if (undoable !== undefined) undoSeqs.set(diagramId, undoable)
}

/** The diagram on screen changed for a fresh one: its own numbers mean nothing now. */
export function forgetDiagramSeqs(diagramId: string): void {
  undoSeqs.delete(diagramId)
  redoSeqs.delete(diagramId)
  lastTouch.delete(diagramId)
}

/**
 * The diagram came back on screen with the steps its tab kept: they are given places at the end of
 * the order, as the newest things. Their numbers before the visit are gone, so nothing older can be
 * measured against them — and a step of the tree taken this session stands in the order where it
 * happened, answered only once the restored steps have had their own turns back.
 */
export function restoreContentSeqs(diagramId: string, entries: number): void {
  const seqs: number[] = []
  for (let at = 0; at < entries; at++) seqs.push(++counter)
  undoSeqs.set(diagramId, seqs)
  redoSeqs.set(diagramId, [])
  if (entries > 0) lastTouch.set(diagramId, seqs.at(-1)!)
  else lastTouch.delete(diagramId)
}

/** A fresh page: everything forgotten. */
export function forgetContentSeqs(): void {
  undoSeqs.clear()
  redoSeqs.clear()
  lastTouch.clear()
}

/** A structural step opened a new history branch, so nothing previously undone can be redone. */
export function forgetRedoSeqs(): void {
  redoSeqs.clear()
}
