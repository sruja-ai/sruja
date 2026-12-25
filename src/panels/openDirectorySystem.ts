import type { DirectoryBlock } from '../io/directoryEntry.ts'
import { linkedDiagrams } from '../io/diagramLinks.ts'
import { landAt } from '../io/landAt.ts'
import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import { fileIdOf, keptSave, useDiagrams } from '../state/diagrams.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { openKeptCopy } from '../state/openTeamSystem.ts'
import { visitOverview } from '../state/overviewNavigation.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** The id of the button that opens a result of the directory. */
export const resultIdOf = (id: string): string => `directory-${id}`

/** Where a matched block is in a copy on this device, or undefined when it is not there any more. */
function spotInCopy(copyId: string, block: DirectoryBlock): { id: string; block: string } | undefined {
  // The result names a diagram by its id in the published file. A file of one diagram names none.
  const diagram = linkedDiagrams(keptSave(), copyId).find((one) => (block.diagram === undefined ? one.id === copyId : fileIdOf(one.id) === block.diagram))
  return diagram?.model.nodes.some((node) => node.id === block.block) ? { id: diagram.id, block: block.block } : undefined
}

/**
 * Opens a system of the directory at the block given, or at its Overview. Someone who has a copy on this device gets
 * that one (`openKeptCopy`). Otherwise the latest published version is opened beside the person's own diagrams. When it cannot be opened, the reason is said, and the results are read again since the link may be gone.
 */
export async function openDirectorySystem(system: DirectorySystem, block?: DirectoryBlock): Promise<void> {
  const back = {
    label: 'Back to results',
    run: () => {
      useDirectorySearch.getState().returnTo(system.id)
      useUi.getState().setLibrary(true)
    },
  }
  const wasKept = await openKeptCopy({ link: system.id, title: system.title, back, spotIn: block && ((copyId) => spotInCopy(copyId, block)) })
  if (wasKept !== null) return
  // What came is told by the open itself. Another diagram can be opened meanwhile, so the one on screen does not say.
  const published = new Set<string>()
  let isOpen = false
  await useDiagrams.getState().openShared({ id: system.id, key: null }, (diagramIds) => {
    isOpen = true
    for (const id of diagramIds) published.add(id)
  })
  if (!isOpen) {
    await useDirectorySearch.getState().refresh()
    return
  }
  useUi.getState().setLibrary(false)
  if (block === undefined) visitOverview()
  // A diagram that is no longer published can still be here, in a copy that was opened before.
  else if (block.diagram !== undefined && !published.has(block.diagram)) useUi.getState().toast('info', 'That diagram is no longer in the published system.')
  else if (block.diagram !== undefined) await landAt({ diagram: block.diagram, block: block.block })
  else if (useDiagram.getState().model.nodes.some((node) => node.id === block.block)) useUi.getState().select({ nodes: [block.block] })
  else useUi.getState().toast('info', 'That block is no longer in the published diagram.')
  useUi.getState().toast('info', `This is a copy of the published “${system.title}”. Changes you make stay on this device until you share them.`, { action: back })
}
