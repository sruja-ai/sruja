import { firebaseAuth } from '../io/firebaseAuth.ts'
import { useDiagrams } from './diagrams.ts'
import { useLinkedSystemNames } from './linkedSystemNames.ts'
import { visitOverview } from './overviewNavigation.ts'
import { useUi } from './ui.ts'

/**
 * Opens the latest published version of the system a block stands for, as a copy beside the person's own diagrams, with
 * a way back to the block. When it cannot be opened, `openShared` says why and the open diagram stays as it is.
 */
export async function openLinkedSystem(link: string, block: string): Promise<void> {
  const names = useLinkedSystemNames.getState()
  // One press opens one copy, however long the answer takes.
  if (names.opening !== null) return
  const { id, name } = useDiagrams.getState()
  const title = names.names[link]?.title
  let isOpen = false
  names.setOpening(link)
  try {
    // Run by the open itself, since someone who is signed out signs in from its message and the open goes on after that.
    await useDiagrams.getState().openShared({ id: link, key: null }, () => {
      isOpen = true
      visitOverview()
      useUi.getState().toast('info', `This is a copy of ${title ? `the published “${title}”` : 'the published system'}. Changes you make stay on this device until you share them.`, {
        action: { label: `Back to “${name}”`, run: () => void useDiagrams.getState().open(id, { selected: { nodes: [block], edges: [] } }) },
      })
    })
  } finally {
    names.setOpening(null)
  }
  // The name is looked up again, since access may have been taken away after it was read.
  if (!isOpen && firebaseAuth().current() !== null) await names.forget(link)
}
