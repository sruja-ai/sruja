import { firebaseAuth } from '../io/firebaseAuth.ts'
import { importDiagram } from '../io/importExport.ts'
import { fetchTeamVersion, fetchTeamVersions, shareRefusalReason } from '../io/share.ts'
import { buildTeamRevisions, extractDiagramModel } from '../io/timeline.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import type { Model } from '../model/types.ts'
import { fileIdOf, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { openVersionAt } from './linkOpen.ts'

export type TeamVersionListResult =
  | { status: 'signed-out' }
  | { status: 'ready'; revisions: TimelineRevision[] }
  | { status: 'error'; error: string }

/** Loads the published version list for a team link without leaving pending UI on rejected requests. */
export async function loadTeamVersionList(shareId: string): Promise<TeamVersionListResult> {
  try {
    if (firebaseAuth().current() === null) return { status: 'signed-out' }
    const token = await firebaseAuth().idToken()
    if (!token) return { status: 'signed-out' }
    const reply = await fetchTeamVersions(shareId, token)
    if (!reply.ok) return { status: 'error', error: shareRefusalReason(reply.reason, 'open') }
    return { status: 'ready', revisions: buildTeamRevisions(shareId, reply.value) }
  } catch {
    return { status: 'error', error: 'The service could not be reached. Try again later.' }
  }
}

export type TeamSnapshotBatchResult = {
  loaded: Record<string, { model: Model; matchedId: boolean }>
  error: string | null
}

/** Fetches and parses selected team version snapshots, matching against the diagram's published source ID. */
export async function loadTeamVersionSnapshots(
  needed: readonly TimelineRevision[],
  openId: string,
): Promise<TeamSnapshotBatchResult> {
  const loaded: Record<string, { model: Model; matchedId: boolean }> = {}
  let error: string | null = null
  try {
    const token = await firebaseAuth().idToken()
    if (!token) return { loaded, error: 'Sign in to load published version snapshots for comparison.' }
    const sourceId = fileIdOf(openId)
    for (const rev of needed) {
      const info = rev.teamVersion
      if (!info) continue
      const reply = await fetchTeamVersion(info.share, info.n, token)
      if (!reply.ok) {
        error = shareRefusalReason(reply.reason, 'open')
        continue
      }
      const parsed = await importDiagram(JSON.stringify(reply.value.diagram))
      if (!parsed.ok) {
        error = `Version ${info.n} could not be parsed for comparison.`
        continue
      }
      loaded[rev.id] = extractDiagramModel(parsed, sourceId)
    }
    return { loaded, error }
  } catch {
    return { loaded, error: 'Could not load published version snapshots. Try again later.' }
  }
}

/** Next endpoint selection and retry tick when a user clicks a From or To milestone button. */
export function selectTimelineEndpoint(
  clickedId: string,
  activeId: string | null,
  loadError: string | null,
): { id: string; retry: boolean } {
  return { id: clickedId, retry: clickedId === activeId && loadError !== null }
}

/** Captures the active revision chain's origin visit before opening a published version, keyed to the opened copy. */
export function openTeamRevision(rev: TimelineRevision, openId: string): void {
  const ui = useUi.getState()
  const info = rev.teamVersion
  if (!info) return
  const diagrams = useDiagrams.getState()
  const present = ui.timelineVisits[openId] ?? {
    diagramId: diagrams.id,
    trail: diagrams.trail,
    viewport: diagrams.viewport,
    selected: ui.selected,
    tab: ui.tab,
    panelOpen: ui.panelOpen,
  }
  ui.setTimeline(false)
  void openVersionAt(info.share, info.n, info.landing).then(
    () => {
      const nextId = useDiagrams.getState().id
      if (nextId !== openId && nextId !== present.diagramId) {
        useUi.getState().setTimelineVisit(nextId, present)
      }
    },
    () => {
      useUi.getState().toast('error', 'Could not open that published version. Try again later.')
    },
  )
}

/** Closes the timeline and restores the original visit only when the open diagram belongs to an active revision chain. */
export function returnFromTimeline(openId: string): void {
  const ui = useUi.getState()
  const present = ui.timelineVisits[openId]
  ui.setTimeline(false)
  if (!present) return
  ui.setTimelineVisit(openId, null)
  if (present.diagramId !== openId) {
    void useDiagrams.getState().historyTo(present.diagramId, present.trail, null, {
      history: 'replace',
      viewport: present.viewport,
      tab: present.tab,
      selected: present.selected,
      panelOpen: present.panelOpen,
    })
  }
}
