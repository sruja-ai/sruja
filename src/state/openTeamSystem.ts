import { diagramsKept, useDiagrams } from './diagrams.ts'
import { useLinkedSystemNames } from './linkedSystemNames.ts'
import { visitOverview } from './overviewNavigation.ts'
import { useTeamHead } from './teamHead.ts'
import { originOf } from './teamLinks.ts'
import { teamOriginOf } from './teamOrigin.ts'
import { useUi } from './ui.ts'
import type { Toast } from './uiToasts.ts'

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
 * Opens the copy of a team link that is on this device, as it was left. It is never updated or replaced. `spotIn`
 * names a block of the copy to go to, and without one the copy's Overview is shown. Returns null when there is no
 * copy here, and false when the copy could not be opened.
 */
export async function openKeptCopy({ link, title, back, spotIn }: {
  link: string
  title?: string
  back: NonNullable<Toast['action']>
  spotIn?: (copyId: string) => { id: string; block: string } | undefined
}): Promise<boolean | null> {
  const copy = copyOfLink(link)
  if (!copy) return null
  const spot = spotIn?.(copy.id)
  const id = spot?.id ?? copy.id
  const wasOnLink = teamOriginOf(useDiagrams.getState().id)?.share === link
  await useDiagrams.getState().open(id, { pick: spot?.block })
  if (useDiagrams.getState().id !== id) return false
  useUi.getState().setLibrary(false)
  // The Overview of a copy that was moved inside another system would be about that other one.
  if (!spot && copy.isTop) visitOverview()
  // The newer version bar asks as the link changes. Coming from a diagram of the same link, it is asked again here.
  if (wasOnLink) {
    useTeamHead.getState().clear()
    void useTeamHead.getState().ask(link)
  }
  useUi.getState().toast('info', `This is the copy of ${title ? `“${title}”` : 'that system'} you already have, from version ${copy.version}.`, { action: back })
  return true
}

/**
 * Opens another team's published system at its Overview, with a way back. Someone who has a copy on this device gets
 * that one (`openKeptCopy`). Otherwise the latest published version is opened as a new copy.
 * Returns whether a system was opened. When none was, `openShared` says why and the open diagram stays as it is.
 */
export async function openTeamSystem({ link, title, goBack }: { link: string; title?: string; goBack: (id: string) => Promise<void> }): Promise<boolean> {
  const { opening, setOpening } = useLinkedSystemNames.getState()
  // One press opens one copy, however long the answer takes.
  if (opening !== null) return false
  const { id, name } = useDiagrams.getState()
  const back = { label: `Back to “${name}”`, run: () => void goBack(id) }
  let isOpen = false
  setOpening(link)
  try {
    const wasKept = await openKeptCopy({ link, title, back })
    if (wasKept !== null) return wasKept
    // Run by the open itself, since someone who is signed out signs in from its message and the open goes on after that.
    await useDiagrams.getState().openShared({ id: link, key: null }, () => {
      isOpen = true
      visitOverview()
      useUi.getState().toast('info', `This is a copy of ${title ? `the published “${title}”` : 'the published system'}. Changes you make stay on this device until you share them.`, { action: back })
    })
  } finally {
    setOpening(null)
  }
  return isOpen
}
