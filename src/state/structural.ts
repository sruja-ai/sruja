import { isBlank } from '../model/defaults.ts'
import { DEFAULT_VIEWPORT, UNTITLED_DIAGRAM } from '../io/storage.ts'
import { storedDiagram } from '../io/diagrams.ts'
import type { Saved, StoredDiagram } from '../io/storage.ts'
import { upsertDiagram as upsert, removeDiagram as without } from '../io/diagrams.ts'
import { blocksWithInsides, descendantIds } from '../io/systems.ts'
import { redo, undo } from './history.ts'
import { diagramsWithLive, keptSave, useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { changedElsewhereSince, withGrownHeights } from './staleTab.ts'
import type { StructuralStep } from './structuralStep.ts'
import { editingLocked } from './editingLock.ts'
import { useUi } from './ui.ts'
import { forgetRedoSeqs, lastContentSeq, lastTouchSeq, nextRedoSeq, nextSeq, onContentChange, holdContentSeq, releaseContentSeq, takeBackRedoSeq } from './editClock.ts'

/*
 * The changes that hold more than one diagram — a child made for a block, a subtree taken away, a
 * system copied or deleted — are kept here as steps, each with the whole of what it found and the
 * whole of what it left. Going back puts what it found where it was, ids and views and all; going
 * forward again does what the step did. They are kept with the page, not with the browser: a reload
 * forgets them, and what is kept stands.
 *
 * One key answers "take that back": while a structural step is the newest thing that happened, it is
 * the one that answers; otherwise the diagram on screen takes its own step back. The two never both
 * move at once, so nothing is skipped and nothing is taken twice.
 */

let past: StructuralStep[] = []
let future: StructuralStep[] = []
/**
 * For each diagram and system of a step that Undo skipped: the number of that step. Older steps hold the diagram as
 * it was before the step, so putting them back would undo a part of it.
 */
const skippedSteps = new Map<string, number>()

// A content change forgets the steps that could be done again, the way it forgets the content that could be.
onContentChange(() => {
  future = []
})

/** A structural change was made: it is the newest thing, and nothing is redoable past it. */
export function pushStep(step: Omit<StructuralStep, 'seq'>): void {
  past = [...past, { ...step, seq: nextSeq() }]
  future = []
  forgetRedoSeqs()
  const { history } = useDiagram.getState()
  if (history.future.length > 0) useDiagram.setState({ history: { ...history, future: [] } })
}

/**
 * A step that stands for a taking-back: it joins the pile of things that can be done again, since
 * what it stands for has just been done. Keeps the undone change's original number when known so
 * Redo replays mixed steps in chronological order.
 */
export function pushUndoingStep(step: Omit<StructuralStep, 'seq'>, seq = nextSeq()): void {
  future = [...future, { ...step, seq }]
}

/** The page is fresh: nothing is held. What is kept stands. */
export function forgetSteps(): void {
  skippedSteps.clear()
  past = []
  future = []
}

/** Whether a structural step is the newest thing still undoable, against the diagram on screen's own history. */
export function structuralIsNewest(): boolean {
  const top = past.at(-1)
  return top !== undefined && top.seq > lastContentSeq(useDiagrams.getState().id)
}

/** Whether a structural step is the oldest undone change and should be redone before the open diagram's own history. */
function structuralFutureIsNewest(): boolean {
  const top = future.at(-1)
  if (top === undefined) return false
  const contentSeq = nextRedoSeq(useDiagrams.getState().id)
  return contentSeq === 0 || top.seq < contentSeq
}

/** Which side of a step a direction of travel reads: a reversed step reads them the other way round. */
const sideOf = (step: StructuralStep, direction: 'back' | 'forward'): 'before' | 'after' =>
  step.reversed === true
    ? direction === 'back'
      ? 'after'
      : 'before'
    : direction === 'back'
      ? 'before'
      : 'after'

/** What Undo would answer with next: the newest structural step, or the newest change drawn on the open diagram. */
type UndoPile = 'step' | 'drawing'

/** Says why Undo stops at what it would answer with next, and skips it when there is something older to reach. */
function sayUndoStopped(because: string, ids: readonly string[], pile: UndoPile): void {
  const { history } = useDiagram.getState()
  const { id } = useDiagrams.getState()
  const hasOlder = pile === 'step' ? past.length > 1 || history.past.length > 0 : past.length > 0
  useUi.getState().toast('info', `This step cannot be undone, because ${because}.`, {
    detail: `Nothing was changed, so the newer work is kept. ${hasOlder ? 'Undo again to go on to the step before it.' : 'You can still change it back by hand.'}`,
  })
  if (!hasOlder) return
  const seq = pile === 'step' ? past.at(-1)!.seq : lastContentSeq(id)
  for (const one of pile === 'step' ? ids : [id, ...ids]) skippedSteps.set(one, Math.max(seq, skippedSteps.get(one) ?? 0))
  if (pile === 'step') {
    past = past.slice(0, -1)
    return
  }
  // The older changes of this diagram hold the whole drawing as it was, so none of them can go back either.
  useDiagram.setState({ history: { ...history, past: [] } })
  history.past.forEach(() => releaseContentSeq(id))
}

/**
 * Whether newer work stands where the edit numbered `seq` would be undone or done again: another tab changed one of these
 * diagrams or systems since, or Undo skipped a later step on one. The person is told, and the caller must write nothing.
 */
function stoppedByNewerWork(seq: number, replaced: readonly { id: string; name: string | undefined }[], saved: Saved, direction: 'back' | 'forward', pile: UndoPile): boolean {
  const ids = replaced.map((one) => one.id)
  const keptOf = (id: string) => saved.diagrams.find((diagram) => diagram.id === id) ?? saved.systems[id]
  const nameOf = (id: string) => keptOf(id)?.name ?? replaced.find((one) => one.id === id)?.name ?? UNTITLED_DIAGRAM
  const changed = changedElsewhereSince(seq, ids, saved)
  if (changed !== undefined) {
    const because = `"${nameOf(changed)}" was ${keptOf(changed) === undefined ? 'deleted' : 'changed'} in another tab since`
    if (direction === 'back') sayUndoStopped(because, ids, pile)
    else useUi.getState().toast('info', `This step cannot be done again, because ${because}.`, { detail: 'Nothing was changed, so the newer work is kept. You can still make the change by hand.' })
    return true
  }
  const skippedId = direction === 'back' ? ids.find((id) => (skippedSteps.get(id) ?? 0) > seq) : undefined
  if (skippedId === undefined) return false
  sayUndoStopped(`a later step on "${nameOf(skippedId)}" could not be undone`, ids, pile)
  return true
}

/** Puts one side of the step back where it was: the diagrams, the systems, the history entry, the visitor. Says whether the keeper took it — a refused save leaves every stack exactly where it was, so the step can be tried again. */
async function applyStep(step: StructuralStep, direction: 'back' | 'forward'): Promise<boolean> {
  const side = sideOf(step, direction)
  const saved = keptSave()
  // A zoom-in's step, either way: a child nothing has been drawn in goes and comes back with the
  // step; one that has had work in it stays exactly as it is, and only the visitor moves — even if
  // the work itself has since been taken back. What the visitor has on screen and what is kept both
  // say whether there was work. A redo that finds the child gone applies the step again: it is the
  // child's way back in.
  let changes = step.diagrams
  if (step.blankChild !== undefined) {
    const onScreen = diagramsWithLive(useDiagrams.getState().id, useDiagram.getState().model, saved.diagrams).find((one) => one.id === step.blankChild)
    const kept = saved.diagrams.find((one) => one.id === step.blankChild)
    const absent = onScreen === undefined && kept === undefined
    const drawnIn =
      (onScreen !== undefined && !isBlank(onScreen.model)) ||
      (kept !== undefined && !isBlank(kept.model)) ||
      lastTouchSeq(step.blankChild) > step.seq
    // Drawn-in: the child stays exactly as it is, whichever way the step runs. Absent: there is
    // nothing to take away on the way back, and on the way forward there is everything to bring back.
    if (drawnIn || (absent && side === 'before')) changes = []
  }
  let next: Saved = saved
  for (const change of changes) {
    const want = side === 'before' ? change.before : change.after
    const kept = saved.diagrams.find((one) => one.id === change.id)
    next = want === null ? without(next, change.id).saved : upsert(next, kept ? withGrownHeights(want, kept) : want)
  }
  // Only the systems the step touched are put back or taken away: a system made or named since the
  // step is not the step's to answer for, and it stands exactly as it was left.
  const wanted = side === 'before' ? step.systemsBefore : step.systemsAfter
  const touched = [...new Set([...Object.keys(step.systemsBefore), ...Object.keys(step.systemsAfter)])].filter(
    (id) => step.systemsBefore[id] !== step.systemsAfter[id],
  )
  const replaced = [
    ...changes.map(({ id, before, after }) => ({ id, name: (before ?? after)?.name })),
    ...touched.map((id) => ({ id, name: (step.systemsBefore[id] ?? step.systemsAfter[id])?.name })),
  ]
  if (stoppedByNewerWork(step.seq, replaced, saved, direction, 'step')) return false
  if (touched.length > 0) {
    const systems = { ...next.systems }
    for (const id of touched) {
      const record = wanted[id]
      if (record === undefined) delete systems[id]
      else systems[id] = record
    }
    next = { ...next, systems }
  }
  // Kept first: a browser that refuses the save leaves every pile exactly where it stands, so the
  // step can be taken again — and the screen, the history entry and the visitor's move wait for it.
  if (!useDiagrams.getState().applySaved(next)) return false
  // What the step takes away comes back with the heights it had.
  const left = side === 'before' ? 'after' : 'before'
  for (const change of changes) {
    const [had, kept] = [change[left], saved.diagrams.find((one) => one.id === change.id)]
    if (had && kept) change[left] = withGrownHeights(had, kept)
  }
  // The diagram on screen may be one the step took away. While it is still named as open, the next
  // save would put its empty canvas back where the step removed it — so the name goes first, and
  // the visitor's move below names the diagram that survives.
  if (!next.diagrams.some((diagram) => diagram.id === useDiagrams.getState().id)) {
    useDiagrams.setState({ id: '' })
  }

  // The content entry a compound step held: back onto the diagram's history, or off it again.
  // Preserve `history.future` so other undone content changes remain redoable in order.
  if (step.content !== undefined) {
    const { diagramId, entry, seq } = step.content
    const history = useDiagram.getState().history
    if (side === 'before') {
      useDiagram.setState({ history: { past: [...history.past, entry], future: history.future } })
      if (seq !== undefined) holdContentSeq(diagramId, seq)
    } else {
      useDiagram.setState({ history: { past: history.past.slice(0, -1), future: history.future } })
      releaseContentSeq(diagramId)
    }
  }

  const spot = side === 'before' ? step.openBefore : step.openAfter
  if (spot === null) return true
  const target = keptSave().diagrams.find((diagram) => diagram.id === spot.id)
  if (target === undefined) return true
  // The visitor is put back where the step found or left them. A restore of an undo is not a move
  // the person made, so its entry stands in the place of the one the page is on — and the view the
  // step recorded goes with it, in the one landing, so the camera moves once and not twice.
  await useDiagrams.getState().historyTo(spot.id, spot.trail, undefined, {
    history: 'replace',
    ...(spot.viewport !== null ? { viewport: spot.viewport } : {}),
  })
  return true
}

/** Overlapping asks run one after another: two steps taken at once would each read the same pile top
 *  and the same history, and one of them would be lost between them. */
let queueTail: Promise<unknown> = Promise.resolve()
function queued<T>(run: () => Promise<T>): Promise<T> {
  const done = queueTail.then(run, run)
  queueTail = done.then(() => undefined, () => undefined)
  return done
}

/** The last structural step goes back, whole. False when there is none. */
export function stepBack(): Promise<boolean> {
  return queued(stepBackNow)
}

/** The last structural step is made again. False when there is none. */
export function stepForward(): Promise<boolean> {
  return queued(stepForwardNow)
}

function sayMoveStays({ from, to }: { from: string; to: string }): void {
  const nameOf = (id: string) => keptSave().diagrams.find((diagram) => diagram.id === id)?.name
  const [home, inside] = [nameOf(from), nameOf(to)]
  if (home === undefined || inside === undefined) return
  useUi.getState().toast('info', `Moving blocks to "${inside}" cannot be undone, because either diagram may have changed since.`, {
    detail: `To bring them back, open "${inside}", cut the blocks and paste them into "${home}". Then draw their connections to other blocks again.`,
  })
}

/** The step-back body, unqueued: the queued wrapper is the only caller, so piles and history are
 *  touched by one run at a time. */
async function stepBackNow(): Promise<boolean> {
  const step = past.at(-1)
  if (step === undefined) return false
  if (step.movedOut !== undefined) {
    sayMoveStays(step.movedOut)
    // An older step can still be taken back by asking again. With none, the answer stays the same.
    if (past.length > 1) {
      skippedSteps.set(step.movedOut.from, step.seq)
      past = past.slice(0, -1)
    }
    return false
  }
  // The step leaves its pile only once it has landed: a refused save leaves it tryable again.
  if (!(await applyStep(step, 'back'))) return false
  past = past.slice(0, -1)
  future = [...future, step]
  return true
}

/** The step-forward body, unqueued: see stepBackNow. */
async function stepForwardNow(): Promise<boolean> {
  const step = future.at(-1)
  if (step === undefined) return false
  if (!(await applyStep(step, 'forward'))) return false
  future = future.slice(0, -1)
  past = [...past, step]
  return true
}

/**
 * The one key: the newer history answers. A plain content undo that would leave a diagram hanging
 * from a block that is gone — the making of that block being undone — takes the block and everything
 * beneath it back as one step instead. Whole dispatch — history choice included — runs inside the
 * queue, so an overlapping ask never reads a stale pile or a stale history.
 */
export function stepBackAny(): Promise<void> {
  // Nothing changes in what is only looked at, and nothing in a talk — taking a step back is a
  // change like any other, whoever's history answers.
  const ui = useUi.getState()
  if (editingLocked(ui) || ui.presenting !== null) return Promise.resolve()
  return queued(stepBackAnyNow)
}

async function stepBackAnyNow(): Promise<void> {
  // A held arrow may still be waiting for its timer. Record it before choosing a history.
  useDiagram.getState().finishNudge()
  if (structuralIsNewest()) {
    await stepBackNow()
    return
  }
  const { id } = useDiagrams.getState()
  const state = useDiagram.getState()
  const result = undo(state.history, state.model)
  if (result === undefined) return
  const staying = new Set(result.model.nodes.map((node) => node.id))
  const onScreen = new Set(state.model.nodes.map((node) => node.id))
  // A block going away takes everything that hangs from it: not only the diagrams the diagram on
  // screen opened, but each of theirs, whole, so no diagram is left hanging from one that goes.
  const openNow = useDiagrams.getState().id
  // A block already missing before this step was not taken away by it, so its diagrams are kept.
  const direct = diagramsWithLive(openNow, state.model, keptSave().diagrams).filter(
    ({ parent }) => parent?.diagramId === openNow && onScreen.has(parent.blockId) && !staying.has(parent.blockId),
  )
  // Nothing hangs from the blocks that go: the drawing's own step back answers on its own, in memory.
  if (direct.length === 0) {
    if ((skippedSteps.get(id) ?? 0) > lastContentSeq(id)) {
      sayUndoStopped(`a later step on "${useDiagrams.getState().name}" could not be undone`, [id], 'drawing')
      return
    }
    useDiagram.getState().undo()
    return
  }
  const orphans = direct.flatMap((child) => [child, ...descendantIds(child.id, keptSave().diagrams).map((gone) => keptSave().diagrams.find((own) => own.id === gone)!)])
  // The whole move is computed before anything is changed: the keeper is asked first, and only a
  // landed save is followed by the drawing's own step back and the compound step itself. A refused
  // save leaves the block on the canvas and the history exactly as it was — tryable again.
  const saved = keptSave()
  if (stoppedByNewerWork(lastContentSeq(id), orphans, saved, 'back', 'drawing')) return
  const stored = saved.diagrams.find((diagram) => diagram.id === id)
  // Always capture the live model on screen for `before`: a recent content undo may not have flushed to storage yet.
  const before: StoredDiagram = stored
    ? { ...stored, model: state.model }
    : storedDiagram(state.model, useDiagrams.getState().viewport ?? DEFAULT_VIEWPORT, {
        id,
        name: useDiagrams.getState().name,
        systemId: orphans[0]?.systemId ?? '',
      })
  const after: StoredDiagram = { ...before, model: result.model }
  // What is kept will say what the taking-back leaves: the block gone from the parent, the children gone.
  let synced = saved
  for (const orphan of orphans) synced = without(synced, orphan.id).saved
  synced = upsert(synced, after)
  if (!useDiagrams.getState().applySaved(synced)) return
  useDiagram.getState().undo()
  const seq = takeBackRedoSeq(id)
  // The model `undo()` just pushed onto `history.future` belongs to this compound step, not to the plain redo stack.
  useDiagram.setState({ history: { ...useDiagram.getState().history, future: state.history.future } })
  pushUndoingStep(
    {
      label: 'the block and its inside step back together',
      diagrams: [{ id, before, after }, ...orphans.map((diagram) => ({ id: diagram.id, before: diagram, after: null as StoredDiagram | null }))],
      systemsBefore: saved.systems,
      systemsAfter: saved.systems,
      openBefore: null,
      openAfter: null,
      reversed: true,
      content: { diagramId: id, entry: state.history.past.at(-1)!, seq },
    },
    seq,
  )
}

/** The one key forward: the newer history answers — whole dispatch inside the queue, as back is. */
export function stepForwardAny(): Promise<void> {
  const ui = useUi.getState()
  if (editingLocked(ui) || ui.presenting !== null) return Promise.resolve()
  return queued(stepForwardAnyNow)
}

async function stepForwardAnyNow(): Promise<void> {
  const ui = useUi.getState()
  if (editingLocked(ui) || ui.presenting !== null) return
  useDiagram.getState().finishNudge()
  if (structuralFutureIsNewest()) {
    await stepForwardNow()
    return
  }
  const { id } = useDiagrams.getState()
  const state = useDiagram.getState()
  const result = redo(state.history, state.model)
  if (result === undefined) return
  const staying = new Set(result.model.nodes.map((node) => node.id))
  const removed = state.model.nodes.map((node) => node.id).filter((blockId) => !staying.has(blockId))
  const withInside = blocksWithInsides(id, removed, diagramsWithLive(id, state.model, keptSave().diagrams))
  if (withInside.length > 0) {
    ui.toast('info', 'This step cannot be done again because a block it removes now has a diagram inside.', {
      detail: 'Nothing was changed. Delete the block if you want the diagram inside it to go too.',
    })
    return
  }
  useDiagram.getState().redo()
}
