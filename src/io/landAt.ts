import { keptSave, localIdOf, localSystemOf, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { Landing } from './compare.ts'

// Apart from startup.ts, so that a sheet fetched later can use it without sharing everything startup imports.

/**
 * Opens the diagram and selects the block a share link or watcher landing names (`&d=`, `&b=`).
 * `here.diagram` is the id in the shared file; opening gave each diagram a new local id (`localIdOf`).
 */
export async function landAt(here: Landing): Promise<void> {
  const id = localIdOf(here.diagram)
  const listing = useDiagrams.getState().listing
  if (!listing.some((one) => one.id === id)) {
    // `sys` names the system the file said the diagram belongs to; when the named diagram itself
    // is not in the opened bundle, still take the visitor to that system without adding history.
    if (here.system !== undefined) {
      const local = localSystemOf(here.system)
      const own = keptSave().diagrams.find((one) => one.id === useDiagrams.getState().id)?.systemId
      if (local !== undefined && local !== own) await useDiagrams.getState().openSystem(local, { history: 'replace' })
    }
    useUi.getState().toast('info', 'That diagram is not in the link that was opened.')
    return
  }
  if (id !== useDiagrams.getState().id) await useDiagrams.getState().open(id, { history: 'replace' })
  if (here.block) {
    const model = useDiagram.getState().model
    if (model.nodes.some((node) => node.id === here.block)) useUi.getState().select({ nodes: [here.block] })
    else useUi.getState().toast('info', 'That block is not in the diagram the link named.')
  }
}
