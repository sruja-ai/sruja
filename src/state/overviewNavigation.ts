import type { OverviewTab } from '../io/navLink.ts'
import { linkTargetIn } from '../io/share.ts'
import { compactReviewWindow } from './layout.ts'
import { currentSystemId, localIdOf, rememberCurrentVisit, useDiagrams } from './diagrams.ts'
import { journeyOf, remember, screenOf } from './navHistory.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

// Each visit is one history entry. Moving between tabs updates that entry, so Back
// returns to the tab that opened a drawing without replaying every tab click.

/** The address the page arrived at, read once, the way the shell reads its own: every move of the visit writes the address of where it stands, and only the arrival says what was asked for by name. */
const arrivedAt = typeof window === 'undefined' ? null : { search: window.location.search, hash: window.location.hash }

/**
 * Whether the page arrived at an address naming the diagram `open`: a local route's `diagram=`, or a share link's `&d=`
 * in the hash — said in the ids of the file it came from, where opening gave the diagrams local ones. Such an ask is for
 * the drawing named, whatever its size, and is never traded for the overview.
 */
export function arrivedAtNamesOpenDiagram(arrived: { search: string; hash: string } | null, open: string): boolean {
  if (arrived === null) return false
  const query = new URLSearchParams(arrived.search)
  const named = query.get('diagram') ?? (query.has('example') ? query.get('d') : null) ?? linkTargetIn(arrived.hash)?.diagram ?? null
  return named !== null && localIdOf(named) === open
}

export function requestedDiagramOnArrival(): boolean {
  return arrivedAtNamesOpenDiagram(arrivedAt, useDiagrams.getState().id)
}

/** The diagrams this visit has already landed on their overview once: the landing is offered once, and the person's own asks for the drawing after it are kept. */
const landedOverview = new Set<string>()

/**
 * Says whether a diagram that has just been opened, on a phone-sized screen, is first read as the system overview rather
 * than as a canvas fitted too small to read: what opened stands at the top of its system, nothing on it is picked out,
 * the arrival asked for no drawing by name, and this diagram has not been sent to the overview once already this visit.
 * Whether the fit would really be too small to read is the canvas's to measure. A diagram inside the tree — reached by
 * opening a block, or named by a deep link (`&d=`) — stands further along its trail, and a deep link that names a block
 * (`&b=`) is picked out: both are asks for the drawing, and keep it.
 */
export function phoneOpensOnOverview(): boolean {
  if (!compactReviewWindow()) return false
  const ui = useUi.getState()
  if (ui.presenting !== null || ui.overview) return false
  if (ui.selected.nodes.length > 0 || ui.selected.edges.length > 0) return false
  const { id, trail } = useDiagrams.getState()
  if (trail.length > 0) return false
  if (requestedDiagramOnArrival()) return false
  return !landedOverview.has(id)
}

/** Marks the diagram whose landing went to the overview, so the landing is never taken back from the person again this visit. */
export function markOverviewLanding(diagramId: string): void {
  landedOverview.add(diagramId)
}

export function visitOverview(tab: OverviewTab = 'home', switching = false): void {
  const { id, trail } = useDiagrams.getState()
  const ui = useUi.getState()
  const systemId = currentSystemId() ?? undefined
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  if (!ui.overview && !switching) remember({ id, trail, systemId, pick, ...journeyOf(ui, useDiagram.getState().model), ...screenOf(ui) }, true)
  // The overview entry keeps the journey too: returning to it (and resuming from there) restores
  // the preview the diagram was left with, step and all.
  remember({ id, trail, systemId, pick, overview: tab, ...journeyOf(ui, useDiagram.getState().model), ...screenOf(ui) }, ui.overview && !switching)
  ui.setOverview(true, tab)
}

export async function visitSystem(systemId: string): Promise<void> {
  const switching = currentSystemId() !== systemId
  if (switching) {
    // The switch clears the screen state as it opens the other system, so the departing diagram's
    // entry keeps its selection, tab and journey step before anything changes.
    rememberCurrentVisit()
    await useDiagrams.getState().openSystem(systemId, { history: 'none' })
  }
  if (currentSystemId() === systemId) visitOverview('home', switching)
}

export function resumeDiagram(): void {
  const ui = useUi.getState()
  if (!ui.overview) return
  const { id, trail } = useDiagrams.getState()
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  remember({ id, trail, systemId: currentSystemId() ?? undefined, pick, ...journeyOf(ui, useDiagram.getState().model), ...screenOf(ui) })
  ui.setOverview(false)
}
