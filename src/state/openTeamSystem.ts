import { diagramsKept, useDiagrams } from './diagrams.ts'
import { useLinkedSystemNames } from './linkedSystemNames.ts'
import { visitOverview } from './overviewNavigation.ts'
import { originOf } from './teamLinks.ts'
import { useUi } from './ui.ts'

/** The diagram on this device that came from a team link: the newest version of it, and of those the one saved last. */
function copyOfLink(link: string): { id: string; version: number; isTop: boolean } | undefined {
  return diagramsKept()
    .flatMap(({ id, parent, savedAt }) => {
      const origin = originOf(id)
      return origin?.share === link ? [{ id, version: origin.version, isTop: parent === null, savedAt }] : []
    })
    .sort((one, other) => other.version - one.version || other.savedAt - one.savedAt)[0]
}

/**
 * Opens another team's published system at its Overview, with a way back. Someone who has a copy on this device gets
 * that one as they left it, with their changes. Otherwise the latest published version is opened as a new copy.
 * Returns whether a system was opened. When none was, `openShared` says why and the open diagram stays as it is.
 */
export async function openTeamSystem({ link, title, goBack }: { link: string; title?: string; goBack: (id: string) => Promise<void> }): Promise<boolean> {
  const { opening, setOpening } = useLinkedSystemNames.getState()
  // One press opens one copy, however long the answer takes.
  if (opening !== null) return false
  const { id, name } = useDiagrams.getState()
  const back = { action: { label: `Back to “${name}”`, run: () => void goBack(id) } }
  let isOpen = false
  setOpening(link)
  try {
    const copy = copyOfLink(link)
    if (copy) {
      await useDiagrams.getState().open(copy.id)
      isOpen = useDiagrams.getState().id === copy.id
      if (!isOpen) return false
      // The Overview of a copy that was moved inside another system would be about that other one.
      if (copy.isTop) visitOverview()
      useUi.getState().toast('info', `This is the copy of ${title ? `“${title}”` : 'that system'} you already have, from version ${copy.version}.`, back)
      return true
    }
    // Run by the open itself, since someone who is signed out signs in from its message and the open goes on after that.
    await useDiagrams.getState().openShared({ id: link, key: null }, () => {
      isOpen = true
      visitOverview()
      useUi.getState().toast('info', `This is a copy of ${title ? `the published “${title}”` : 'the published system'}. Changes you make stay on this device until you share them.`, back)
    })
  } finally {
    setOpening(null)
  }
  return isOpen
}
