import { addressFor, lensOf, lensForTab, overviewTabOf, type Lens, type OverviewTab } from '../io/navLink.ts'
import { flowsOf, stepsOf } from '../model/flows.ts'
import type { Model } from '../model/types.ts'
import type { Stop } from '../io/storage.ts'
import type { UiState } from './ui.ts'
import type { Tab } from './uiTabs.ts'

/*
 * The browser's Back and Forward as a way through diagrams (spec 19, N.2b). Every move to another
 * diagram adds an entry whose state holds the diagram, its system, the way to it and the block to
 * land on. What is written, and whether anything is written at all, is the landing's own call: the
 * caller says push, replace or none, so a landing the browser chose or a restore the undo made can
 * never put an entry in of its own accord.
 */

/** What a landing tells the browser's history to do: write a new entry, stand in the place of the current one, or leave the history alone. */
export type HistoryPolicy = 'push' | 'replace' | 'none'

export type MapVisit = { cursor: string; scroll: number; revision: number }

function readVisit(value: unknown): MapVisit | undefined {
  if (!value || typeof value !== 'object') return
  const { cursor, scroll, revision } = value as Partial<MapVisit>
  if (!cursor || typeof cursor !== 'string' || typeof scroll !== 'number' || !Number.isFinite(scroll) || scroll < 0 ||
    typeof revision !== 'number' || !Number.isFinite(revision)) return
  return { cursor, scroll, revision }
}

/** The browser entry can remember navigation, never a saved model or a copy of its contents. */
export function currentMapVisit(systemId: string, id: string): MapVisit | undefined {
  try {
    const state = history.state
    if (state?.id === id && state.systemId === systemId) return readVisit(state.mapVisit)
  } catch { /* History may be unavailable in a sandboxed embed. */ }
}

export function rememberMapVisit(systemId: string, id: string, visit: MapVisit) {
  try {
    const state = history.state
    if (state?.id !== id || state.systemId !== systemId) return
    history.replaceState({ ...state, mapVisit: visit }, '')
  } catch { /* The map still works without history. */ }
}

export type NavEntry = {
  mapVisit?: MapVisit
  /** The diagram to show. */
  id: string
  /** The diagrams above it, outermost first. */
  trail: Stop[]
  /** The block to pick on arrival, such as the one that opened the next diagram. */
  pick?: string | null
  /** The system the diagram belongs to, so the address can name where it lives. */
  systemId?: string
  overview?: OverviewTab
  lens?: Lens
  /** The side panel tab the diagram was left on, so Back returns to it. */
  tab?: Tab
  /** The blocks and edges selected when the entry was written, including none, so Back restores it. */
  selected?: { nodes: string[]; edges: string[] }
  /** Whether the side panel was open when the entry was written. */
  panelOpen?: boolean
  journey?: string
  /**
   * The step of the journey to show on arrival. Null says the visit had a journey open with no
   * step picked, so none is highlighted; absent is an older entry, whose first step shows.
   */
  journeyStep?: string | null
}

export type ScreenState = { tab: Tab; panelOpen: boolean; selected: { nodes: string[]; edges: string[] } }

/** Snapshots the side panel tab and exact selection, including an empty one, for a history entry. */
export function screenOf(ui: ScreenState): ScreenState {
  return { tab: ui.tab, panelOpen: ui.panelOpen, selected: { nodes: [...ui.selected.nodes], edges: [...ui.selected.edges] } }
}

/** Keeps only the blocks and links in the recorded selection that the model still has. */
export function existingSelection(selected: ScreenState['selected'], model: Pick<Model, 'nodes' | 'edges'>): ScreenState['selected'] {
  const nodeIds = new Set(model.nodes.map((node) => node.id))
  const edgeIds = new Set(model.edges.map((edge) => edge.id))
  return {
    nodes: selected.nodes.filter((id) => nodeIds.has(id)),
    edges: selected.edges.filter((id) => edgeIds.has(id)),
  }
}

/** The tab a restored screen shows: the recorded one, or the one its selection calls for. */
export function restoredTab(selected: ScreenState['selected'], tab: Tab | undefined, challenge: boolean): Tab {
  if (tab !== undefined) return tab
  if (selected.nodes.length === 0 && selected.edges.length === 0) return challenge ? 'challenge' : 'review'
  return 'properties'
}

/** The journey the Flows tab is showing, and its step: what Back and Forward reopen. The step is named even when none is picked (null), so a return highlights none rather than the first. */
export function journeyOf(ui: Pick<UiState, 'tab' | 'flowId' | 'stepId'>, model: Pick<Model, 'flows'>): { journey?: string; journeyStep?: string | null } {
  if (ui.tab !== 'flows') return {}
  // The tab shows the first flow when none is named, so the entry names that one too.
  const flows = flowsOf(model)
  const flow = flows.find((one) => one.id === ui.flowId) ?? flows[0]
  if (!flow) return {}
  return { journey: flow.id, journeyStep: ui.stepId }
}

/**
 * Puts the journey preview an entry kept back on screen, or clears the one there is when it kept
 * none: a return must never leave a later visit's step highlighted. A step of null highlights
 * none; a step absent (an older entry) shows the journey's first step still kept, as before.
 * Says whether a journey of the diagram was restored, for callers that decide the tab after it.
 */
export function restoreJourney(
  ui: Pick<UiState, 'recording' | 'setFlow' | 'setStep'>,
  model: Pick<Model, 'flows'>,
  journey: string | null,
  step: string | null | undefined,
): boolean {
  // A recording owns the Flows tab's flow and step while it runs; a return never clears them under it.
  if (ui.recording) return false
  const flow = journey === null ? undefined : flowsOf(model).find((one) => one.id === journey)
  if (!flow) {
    ui.setFlow(null)
    ui.setStep(null)
    return false
  }
  ui.setFlow(flow.id)
  if (step === null) {
    ui.setStep(null)
    return true
  }
  const steps = stepsOf(model, flow)
  ui.setStep(step !== undefined && steps.some((one) => one.id === step) ? step : (steps[0]?.id ?? null))
  return true
}

const TABS: readonly Tab[] = ['changes', 'review', 'properties', 'challenge', 'flows']

function tabOf(value: unknown): Tab | undefined {
  return TABS.find((tab) => tab === value)
}

function stringsOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const list: unknown[] = value
  const strings = list.filter((item): item is string => typeof item === 'string')
  return strings.length === list.length ? strings : undefined
}

function selectionOf(value: unknown): { nodes: string[]; edges: string[] } | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { nodes, edges } = value as { nodes?: unknown; edges?: unknown }
  const nodeIds = stringsOf(nodes)
  const edgeIds = stringsOf(edges)
  if (nodeIds === undefined || edgeIds === undefined) return undefined
  return { nodes: nodeIds, edges: edgeIds }
}

/**
 * Puts a diagram on the browser's history. `replace` stands the entry in the place of the one the
 * page is on — the page the person is already on, or a landing that took the place of one that
 * went. Nothing is written for a landing that was not the person's own move; the callers say so.
 */
export function remember(entry: NavEntry, replace = false): void {
  try {
    // Refreshing the current overview entry on return must retain its expanded concern.
    const prior = replace && entry.overview === 'home' ? history.state : null
    const expanded = prior?.overview === 'home' && prior.id === entry.id && typeof prior.expandedConcern === 'string'
      ? { expandedConcern: prior.expandedConcern } : {}
    const mapVisit = replace && entry.systemId ? currentMapVisit(entry.systemId, entry.id) : undefined
    // Preserve lens routes when a pop or a selection refreshes this same visit.
    const lens = entry.lens ?? (replace && (entry.overview || entry.panelOpen !== false) && history.state?.id === entry.id && lensOf(history.state.lens)
      ? lensForTab(entry.overview ?? entry.tab ?? 'properties') : undefined)
    const state = { ...entry, ...(lens && { lens }), ...expanded, ...(mapVisit && { mapVisit }), pick: entry.pick ?? null, systemId: entry.systemId ?? null }
    // The address names where the person is, so a reload comes back to it. A landing with no system
    // to name (a save from between the changes) leaves the address as it stands.
    const at =
      entry.systemId === undefined || entry.systemId === ''
        ? undefined
        : addressFor(location.pathname, location.search, location.hash, entry.systemId, entry.id, entry.overview, lens)
    if (at === undefined) {
      if (replace) history.replaceState(state, '')
      else history.pushState(state, '')
    } else if (replace) history.replaceState(state, '', at)
    else history.pushState(state, '', at)
  } catch {
    // A browser that refuses history still works; only Back and Forward through diagrams are lost.
  }
}

/** Reads the entry the browser just chose. Nothing when the state is not one of these. An entry from before the systems change is read without its system. */
export function entryOf(state: unknown): NavEntry | null {
  if (typeof state !== 'object' || state === null) return null
  const entry = state as Partial<NavEntry>
  if (typeof entry.id !== 'string' || entry.id === '' || !Array.isArray(entry.trail)) return null
  const overview = overviewTabOf(entry.overview)
  const lens = lensOf(entry.lens)
  const tab = tabOf(entry.tab)
  const selected = selectionOf(entry.selected)
  const mapVisit = readVisit(entry.mapVisit)
  return {
    id: entry.id,
    trail: entry.trail,
    ...(mapVisit && { mapVisit }),
    pick: entry.pick ?? null,
    ...(tab ? { tab } : {}),
    ...(selected ? { selected } : {}),
    ...(typeof entry.panelOpen === 'boolean' ? { panelOpen: entry.panelOpen } : {}),
    ...(typeof entry.journey === 'string' ? { journey: entry.journey } : {}),
    ...(typeof entry.journeyStep === 'string' || entry.journeyStep === null ? { journeyStep: entry.journeyStep } : {}),
    ...(overview ? { overview } : {}),
    ...(lens ? { lens } : {}),
    ...(typeof entry.systemId === 'string' ? { systemId: entry.systemId } : {}),
  }
}

/** Whether the diagram an entry names is still kept here. */
export function stillKept(entry: NavEntry, kept: (id: string) => boolean): boolean {
  return kept(entry.id)
}
