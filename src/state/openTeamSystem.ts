import { linkedDiagrams } from '../io/diagramLinks.ts'
import type { LinkedSystem } from '../model/types.ts'
import { diagramsKept, fileIdOf, keptSave, useDiagrams } from './diagrams.ts'
import { useLinkedSystemNames } from './linkedSystemNames.ts'
import { visitOverview } from './overviewNavigation.ts'
import { useTeamHead } from './teamHead.ts'
import { originOf } from './teamLinks.ts'
import { teamOriginOf } from './teamOrigin.ts'
import { useUi } from './ui.ts'
import type { Toast } from './uiToasts.ts'

/** Where a matched block is in a copy on this device, or undefined when it is not there any more. */
export function spotInCopy(copyId: string, block: NonNullable<LinkedSystem['target']>): { id: string; block: string } | undefined {
  // The result names a diagram by its id in the published file. A file of one diagram names none.
  const matches = linkedDiagrams(keptSave(), copyId).filter((one) => (block.diagram === undefined ? one.id === copyId : fileIdOf(one.id) === block.diagram))
  const diagram = matches.length === 1 ? matches[0] : undefined
  return diagram?.model.nodes.some((node) => node.id === block.block) ? { id: diagram.id, block: block.block } : undefined
}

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
  if (spotIn && !spot) useUi.getState().toast('info', 'The linked block is missing from this copy. Check the target with its owner.')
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
export async function openTeamSystem({ link, title, target, goBack }: { link: string; target?: LinkedSystem['target']; title?: string; goBack: (id: string) => Promise<void> }): Promise<boolean> {
  const { opening, setOpening } = useLinkedSystemNames.getState()
  // One press opens one copy, however long the answer takes.
  if (opening !== null) return false
  const { id, name } = useDiagrams.getState()
  const back = { label: `Back to “${name}”`, run: () => void goBack(id) }
  let isOpen = false
  setOpening(link)
  try {
    const spotIn = target && ((id: string) => spotInCopy(id, target))
    const wasKept = await openKeptCopy({ link, title, back, spotIn })
    if (wasKept !== null) return wasKept
    // Run by the open itself, since someone who is signed out signs in from its message and the open goes on after that.
    let landing: Promise<void> | undefined
    await useDiagrams.getState().openShared({ id: link, key: null }, (published) => {
      isOpen = true
      const spot = !target?.diagram || published.includes(target.diagram) ? spotIn?.(useDiagrams.getState().id) : undefined
      if (target && !spot) useUi.getState().toast('info', 'The linked block is missing from this publication. Check the target with its owner.')
      if (!spot) visitOverview()
      const report = () => useUi.getState().toast('info', `This is a copy of ${title ? `the published “${title}”` : 'the published system'}. Changes you make stay on this device until you share them.`, { action: back })
      if (spot) landing = useDiagrams.getState().open(spot.id, { pick: spot.block, history: 'replace' }).then(report)
      else report()
    })
    await landing
  } finally {
    setOpening(null)
  }
  return isOpen
}
