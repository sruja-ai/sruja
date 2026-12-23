import type { BlockLibrary } from '../model/blockLibrary.ts'
import { applyBlockLibrary, planBlockLibrary } from '../model/blockLibraryPlan.ts'
import type { DiagramCore } from './store.ts'

/** The block types a diagram takes from a library. */
export type BlocksSlice = {
  /** Adds the types of a library, or updates the ones that came from it. One undo step. Returns why nothing was added, or null. */
  addBlockLibrary: (library: BlockLibrary) => string | null
}

export function createBlocksSlice(core: DiagramCore): BlocksSlice {
  return {
    addBlockLibrary: (library) => {
      const { model, packs } = core.state()
      const plan = planBlockLibrary(model, library, packs)
      if (plan.problem === null) core.commit(applyBlockLibrary(model, plan))
      return plan.problem
    },
  }
}
