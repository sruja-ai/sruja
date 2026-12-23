import type { DirectoryBlock } from '../io/directoryEntry.ts'
import { landAt } from '../io/startup.ts'
import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import { localIdOf, useDiagrams } from '../state/diagrams.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { visitOverview } from '../state/overviewNavigation.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** The id of the button that opens a result of the directory. */
export const resultIdOf = (id: string): string => `directory-${id}`

/**
 * Opens the latest published version of a system beside the person's own diagrams: at the block given, or at its
 * Overview. When it cannot be opened, the reason is said, and the results are read again since the link may be gone.
 */
export async function openDirectorySystem(system: DirectorySystem, block?: DirectoryBlock): Promise<void> {
  // Another diagram can be opened while this one is on its way, so the diagram on screen does not say whether it came.
  let isOpen = false
  const earlier = new Set(useDiagrams.getState().listing.map((one) => one.id))
  await useDiagrams.getState().openShared({ id: system.id, key: null }, () => (isOpen = true))
  if (!isOpen) {
    await useDirectorySearch.getState().refresh()
    return
  }
  useUi.getState().setLibrary(false)
  if (block === undefined) visitOverview()
  else if (block.diagram !== undefined) {
    // An id that is not in this version of the link can still name a diagram of a copy that was opened before.
    const id = localIdOf(block.diagram)
    if (id !== useDiagrams.getState().id && earlier.has(id)) useUi.getState().toast('info', 'That diagram is no longer in the published system.')
    else await landAt({ diagram: block.diagram, block: block.block })
  }
  else if (useDiagram.getState().model.nodes.some((node) => node.id === block.block)) useUi.getState().select({ nodes: [block.block] })
  else useUi.getState().toast('info', 'That block is no longer in the published diagram.')
  useUi.getState().toast('info', `This is a copy of the published “${system.title}”. Changes you make stay on this device until you share them.`, {
    action: {
      label: 'Back to results',
      run: () => {
        useDirectorySearch.getState().returnTo(system.id)
        useUi.getState().setLibrary(true)
      },
    },
  })
}
