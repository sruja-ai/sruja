import { emptyHistory, redo, undo } from './history.ts'
import type { History } from './history.ts'
import type { DiagramCore } from './store.ts'

/*
 * The undo history's own end: walking the recorded steps back and forward. The writing side — what
 * becomes a step and what does not — is the store core's, through `commit`, `closing` and the
 * gestures; here the steps that were kept are traversed.
 */

export type HistorySlice = {
  history: History
  undo: () => void
  redo: () => void
}

export function createHistorySlice(core: DiagramCore): HistorySlice {
  return {
    history: emptyHistory(),
    undo: () => {
      const { history, model } = core.state()
      const step = undo(history, model)
      if (step) {
        core.set({ ...core.shown(step.model), history: step.history })
        core.watch()?.takenBack()
      }
    },
    redo: () => {
      const { history, model } = core.state()
      const step = redo(history, model)
      if (step) {
        core.set({ ...core.shown(step.model), history: step.history })
        core.watch()?.doneAgain()
      }
    },
  }
}
