import { lensForTab } from '../io/navLink.ts'
import { linkToHere } from '../io/share.ts'
import { shareOf } from '../io/shareRecords.ts'
import { currentSystemId, useDiagrams } from './diagrams.ts'
import { useUi } from './ui.ts'

/*
 * One handler for "copy link to here" (spec 19, N.2b), for both places the item is offered: the
 * block's right-click menu and, under the breadcrumb's last name, the top bar. The wording in both
 * grows from the same predicate as the decision taken here (copyLinkLabel, canvas/contextMenuItems.ts):
 * a link to here exists only where the open diagram is served by a share.
 */

/** Copies a link that opens this system at this diagram, with `blockId` chosen when one is named. Without a share, the Share sheet is opened. */
export async function copyLinkToHere(blockId?: string): Promise<void> {
  const { id } = useDiagrams.getState()
  const had = shareOf(id)
  const page = window.location.href
  // sharedText publishes this local ID even when the timeline tracks a different source file.
  const ui = useUi.getState()
  const lens = ui.overview || ui.panelOpen ? lensForTab(ui.overview ? ui.overviewTab : ui.tab) : undefined
  const link = linkToHere(page, had ? { id: had.id, key: had.key ?? null } : null, { diagram: id, block: blockId, ...(lens && { lens }), system: currentSystemId() ?? undefined })
  if (!link) {
    useUi.getState().toast('info', 'A diagram kept only in this browser has no link anyone else can open. Share it first.')
    useUi.setState({ sharing: true })
    return
  }
  try {
    await navigator.clipboard.writeText(link)
    useUi.getState().toast('success', 'Link to here copied.')
  } catch {
    useUi.getState().toast('info', 'The link could not be copied. Share the diagram and copy its link instead.')
  }
}
