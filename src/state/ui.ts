import { create } from 'zustand'
import type { Point } from '../model/ops.ts'
import type { Step } from '../model/types.ts'
import type { Policy } from '../io/policy.ts'
import type { MigrationReport } from '../io/migrate.ts'

type Tab = 'review' | 'properties' | 'challenge' | 'flows'
/** How the app looks. "system" follows the setting of the computer. */
export type Theme = 'system' | 'light' | 'dark' | 'projector'
export type ResolvedTheme = Exclude<Theme, 'system'>
type Tone = 'info' | 'success' | 'error'

/** What the pointer does on the canvas. */
export type Tool = 'select' | 'hand' | 'connect' | 'box'

/** A page of the sheet under the top bar's More button: its rows, the challenges, or every shortcut. */
export type MorePage = 'main' | 'challenges' | 'shortcuts'

/** A menu opened with a right click: where on the screen, and on what. */
export type ContextMenu = { x: number; y: number; target: 'node' | 'edge' | 'pane' }

/** How the last save went, for the status line. */
export type SavedState = 'idle' | 'saving' | 'saved' | 'unsaved'

/** The quick-add box on the canvas: where it sits on screen, what is typed, and where the block goes. */
export type QuickAdd = {
  x: number
  y: number
  query: string
  /** Where the block should land, in canvas units. Its centre goes there. */
  placeAt?: Point
  /** A block to join the new one to, from that one to this. With no point to land on, the new block lands beside it. */
  connectFrom?: string
}

/** Where a presentation has gone from its own diagram: into one that a block opens. */
export type Away = {
  /** The diagram the scenario belongs to, when known. */
  homeId?: string
  /** The steps of the flow, which belong to a diagram that is not on screen. */
  steps: Step[]
  /** What the flow is called, for the audience. */
  flow: string
  /** Whether a step of the flow went into the other diagram, or the presenter opened it. */
  by: 'step' | 'presenter'
}

/** One diagram entered while recording a scenario, and the block whose marker opened it. */
export type RecordingVisit = { diagramId: string; diagramName: string; blockId: string }

/** Where a multi-level recording started and the diagrams currently entered. */
export type RecordingContext = {
  homeId: string
  homeName: string
  flowId: string
  stack: readonly RecordingVisit[]
}

/**
 * A flow being presented: which one, and which step is on screen, from 0. `stayed` is a step marked to go into another
 * diagram by itself, from which the presenter has brought the talk back: it does not go in again while the presentation
 * stays on it.
 */
export type Presentation = { flowId: string; index: number; away: Away | null; stayed?: number }

/** A diagram being started from a block, or blocks being moved to one, waiting for a name. */
export type DetailRequest = { kind: 'move'; blocks: string[] }

/** The deletion the dialog asks about: blocks with their insides, one diagram with what is beneath it, or a whole system. */
export type DeleteRequest =
  | { kind: 'blocks'; blocks: { id: string; name: string }[]; edges: string[]; withContents?: boolean; diagrams: number }
  | { kind: 'diagram'; diagramId: string; name: string; diagrams: number }
  | { kind: 'system'; systemId: string; name: string; diagrams: number }

/** What a badge on the canvas is on: a block, or a connection. */
export type BadgeTarget = { node: string } | { edge: string }

/** A badge the pointer rests on or the keys hold, for its questions to be listed beside it. `anchor` is the badge itself. */
export type BadgeHover = { target: string; anchor: Element }

/**
 * What a badge on the canvas was pressed for. The review marks the cards, and in a card about several things the row,
 * of that block or connection, for as long as the mark lasts. `byKeys` says the keys pressed the badge, so the focus
 * is to follow to the first card. `at` is when it was pressed: a mark that lasted its time while the review was put
 * away is not shown again when the review comes back.
 */
export type ReviewFocus = { target: string; keys: readonly string[]; byKeys: boolean; at: number }

/** What the review looks at: the diagram on screen, or the whole system it belongs to. */
export type ReviewScope = 'diagram' | 'system'

export type Toast = {
  id: number
  tone: Tone
  message: string
  /** A second line, for example the first things wrong with a file. */
  detail?: string
  action?: { label: string; run: () => void }
  /** Kept when another diagram goes on screen: for what is about the browser itself, and not about a diagram. */
  stays?: boolean
}

/** How many blocks are remembered as used lately. */
const RECENT_LIMIT = 6

/**
 * What is on screen but not in the diagram: the selection, which tab is open, messages.
 * None of this belongs in the saved file or in undo history, so it lives apart from the diagram.
 */
export type UiState = {
  selected: { nodes: string[]; edges: string[] }
  tab: Tab
  paletteOpen: boolean
  /** Whether the left panel shows the blocks or the system map. */
  paletteTab: 'blocks' | 'map'
  /** Whether the system search (`Ctrl/Cmd+K`) is open. */
  searchOpen: boolean
  /** Opens or closes the system search (`Ctrl/Cmd+K`). */
  setSearchOpen: (open: boolean) => void
  /** The tour offered to a newcomer, if one is on. */
  tour: {
    steps: { id: string; name: string; caption: string }[]
    at: number
    started: boolean
    scenario?: { diagramId: string; flowId: string; name: string }
  } | null
  /** Whether the tour has already been offered here. */
  tourOffered: boolean
  /** Diagrams of a system opened in this browser, so the map can mark those not yet seen. */
  seenDiagrams: string[]
  /** Which diagram ids each system's map holds folded away, kept from one visit to the next. */
  mapFolded: Record<string, string[]>
  panelOpen: boolean
  /** What was open before both side panels were hidden, so the same ones come back. */
  panelsBeforeHide: { paletteOpen: boolean; panelOpen: boolean } | null
  /**
   * Whether the person has shown or hidden each panel by hand. Until they have, a panel follows the window: shown
   * where there is room for both beside the canvas, and put away where there is not.
   */
  panelsChosen: { palette: boolean; panel: boolean }
  theme: Theme
  /** The page the More sheet is on, under the top bar, or null when it is closed. The ? key opens it on the shortcuts. */
  morePage: MorePage | null
  /** The block whose name is being typed on the canvas, if any. */
  renaming: string | null
  tool: Tool
  contextMenu: ContextMenu | null
  /** With the connect tool, the block a link is being drawn from after it was clicked. */
  linkFrom: string | null
  saved: SavedState
  /** The blocks panel shows only its icons. */
  paletteCompact: boolean
  /**
   * The person asked for the names of the blocks in a window that folds them away while the review is open. For this visit
   * alone: the next starts with the panel following the window again.
   */
  paletteNamesByHand: boolean
  /**
   * The person asked for the whole map in a window that keeps the left panel a rail of the way down. For this visit alone:
   * the next starts with the panel following the window again.
   */
  mapByHand: boolean
  /**
   * The person folded the blocks panel to its rail in a window too narrow for two panels, where the rail is for the visit
   * alone: the next visit, and a wider window, are with the names again.
   */
  paletteNarrowRail: boolean
  /** Block types used lately, most recent first. */
  recent: string[]
  quickAdd: QuickAdd | null
  /** Whether the sheet for exporting the diagram is open. */
  exporting: boolean
  /** Whether the sheet for comparing the open design with another (or deployed file) is open. */
  comparing: boolean
  /** Which tab CompareDialog opens on. */
  compareMode: 'diagrams' | 'deployed'
  /** Whether the sheet for tidying the drawing is open. */
  tidying: boolean
  /** Whether the sheet for describing a system in words is open. */
  describing: boolean
  /** The diagram the visitor is choosing a new place for, by its id. Nothing when no such choosing is on. */
  movingInto: { childId: string } | null
  /** The system the open choosing has picked, by its id. Nothing until a system is picked, and nothing again when another choosing begins. */
  movingIntoPicked: string | null
  /** The report a migration left to be shown once, with the moment it happened. Nothing once it is shown and dismissed. */
  migrationReport: { at: number; report: MigrationReport } | null
  /** Whether the sheet for the block types the drawing defines is open. */
  customBlocks: boolean
  /** Whether the sheet that shows a scenario as a sequence is open, for the flow open in the Flows tab. */
  sequencing: boolean
  /** Whether the sheet that checks the drawing against policies is open. */
  checking: boolean
  /** The ids of the policies chosen in that sheet: the standard ones, and any imported here. */
  checkedPolicies: readonly string[]
  /** Policies read from a file or an address in this visit, kept until the page is left. */
  importedPolicies: readonly Policy[]
  /** Why a check of a policy is not for this drawing, by "policyId:ruleId". Left out while nothing is said. */
  policyAside: Record<string, string>
  /** Whether the sheet for sharing the diagram by a link is open. */
  sharing: boolean
  /** Whether the Library — the one list of every diagram — is open. It is opened from the name on the bar. */
  library: boolean
  /** How many watched links have something not seen yet: said on the name button, and cleared by the seen rules. */
  unseenWatched: number
  /** Whether the sheet that saves the diagram to Google Drive is open. */
  driveSaving: boolean
  /** Whether the sheet that publishes the next version of the diagram's team link is open. */
  publishing: boolean
  /** The link whose settings are open, with what the sheet needs of it, or null when none is. */
  linkSettings: { id: string; mode: 'team' | 'link'; title: string; expiresAt: string } | null
  /** The block type being dragged from the palette, if any. */
  dragging: string | null
  /** The group a dragged block will land in, if any, so that group can be lit up. */
  groupOver: string | null
  /** The blocks being dragged on the canvas just now. */
  dragged: string[]
  /** Whether the bands of the diagram's layers are drawn. */
  layersShown: boolean
  /** The layer being highlighted: everything else on the canvas is dimmed while one is named. */
  layerFocus: string | null
  /** Groups about to be removed that have blocks inside them. They wait here until the person says whether those blocks go too. */
  removing: { nodes: string[]; edges: string[] } | null
  /** The deletion waiting to be asked about: the dialog reads it and answers to the store. */
  deleting: DeleteRequest | null
  /** This tab has fallen behind another tab's save of the diagram on screen: the card reads it, and stays until it is answered. */
  staleTab: { name: string; deleted: boolean } | null
  /** Blocks a change has just moved. The canvas brings them into view when any of them is off screen. */
  showRequest: readonly string[] | null
  /** A block chosen from search or "Appears in", waiting for the canvas to draw it and bring it into view. */
  focusRequest: { diagramId: string; blockId: string } | null
  /** The flow open in the Flows tab, and the step chosen there, if any. The canvas shows that step. */
  flowId: string | null
  stepId: string | null
  /** Whether clicks on the canvas add steps to the open flow. */
  recording: boolean
  /** Where a cross-diagram recording started and the nested diagrams entered, or null when at home. */
  recordingContext: RecordingContext | null
  /** A diagram about to be started from a block, or blocks about to be moved to one, while it is asked what to call it. */
  detail: DetailRequest | null
  /** Whether the canvas is in view-friendly mode (pan, zoom, inspect, review, play flows without dragging blocks). Defaults to on below 600px. */
  viewOnly: boolean
  /** Whether the person toggled view-friendly mode by hand: once chosen, resizing the window leaves it alone. */
  viewOnlyChosen: boolean
  /** The flow being presented. Nothing about it is saved or undone. */
  presenting: Presentation | null
  /** Whether the tips for getting started stand over the canvas. Shown on a first visit, until they are put away. */
  tips: boolean
  /** Whether the view moves to each step while presenting. */
  followCamera: boolean
  /** Whether the key to the diagram is shown on the canvas. Off until asked for: it takes room from the diagram. */
  legendShown: boolean
  /** The name the last comment was written under, remembered so it is typed once. */
  author: string
  /** Whether a picture that is exported carries the key to the diagram under it. */
  legendInExport: boolean
  /** Whether the small map of the diagram is drawn in the corner of the canvas. Off until asked for. */
  miniMapShown: boolean
  /**
   * True while the view goes on showing the whole diagram as the canvas changes size. It is so from a fit of the whole diagram,
   * and until the view is moved by hand. A fit made by code is not a move by hand.
   */
  viewFollows: boolean
  /** The questions in the review whose list of blocks is open, by their key. Choosing a block opens its properties, so the list is kept for when the review is come back to. */
  reviewOpen: readonly string[]
  /** What the review looks at: the diagram on screen, or every diagram of the system it belongs to. */
  reviewScope: ReviewScope
  /** What the review is marking, from a badge pressed on the canvas, while the mark lasts. */
  reviewFocus: ReviewFocus | null
  /** The badge the pointer rests on or the keys hold, for its questions to be listed beside it. */
  questionTip: BadgeHover | null
  /** The block whose marker's card is showing, from a rest of the pointer, the Space key or a long press. One at a time. */
  peekBlock: string | null
  toasts: Toast[]
  /** The ids of the challenges that were cleared, in the order they were. */
  cleared: string[]

  /** Replaces the selection. Picking something opens its properties unless `keepTab` is set. */
  select: (selection: { nodes?: string[]; edges?: string[] }, options?: { keepTab?: boolean }) => void
  /** Puts one thing in or out of the selection. Putting one in opens its properties. */
  setSelected: (kind: 'nodes' | 'edges', id: string, selected: boolean) => void
  setTab: (tab: Tab) => void
  /** Shows or hides the blocks panel, which is then the person's own choice. */
  togglePalette: () => void
  /** Shows or hides the review panel, which is then the person's own choice. */
  togglePanel: () => void
  /** Shows the review panel on its questions. Where that meant showing the panel, it is then the person's own choice. */
  showReview: () => void
  /** Puts away each panel the person has said nothing about when the window is too narrow for it (`narrow`), and shows them again when it is not. */
  followWindow: (narrow: boolean) => void
  /** Switches view-friendly mode on or off by hand, overriding the phone-size default for this visit. */
  toggleViewOnly: () => void
  /** Sets view-friendly mode to match whether the window is phone-sized, until the person toggles it by hand. */
  followPhone: (phone: boolean) => void
  /** Hides both side panels for a clean canvas. Pressed again, it brings back the ones that were open. */
  toggleAllPanels: () => void
  setTheme: (theme: Theme) => void
  setMorePage: (page: MorePage | null) => void
  setRenaming: (id: string | null) => void
  setTool: (tool: Tool) => void
  setLinkFrom: (id: string | null) => void
  setContextMenu: (menu: ContextMenu | null) => void
  setSaved: (saved: SavedState) => void
  togglePaletteCompact: () => void
  /** Folds the blocks panel to its rail for this visit, in a window too narrow for two panels. */
  togglePaletteNarrowRail: () => void
  /** Chooses the blocks or the system map in the left panel. */
  setPaletteTab: (tab: 'blocks' | 'map') => void
  /** Marks a diagram as having been opened here. */
  markSeen: (id: string) => void
  /** Remembers which rows of one system's map are folded away, so they are folded next visit too. */
  setMapFolded: (systemId: string, ids: readonly string[]) => void
  /** Says whether the names of the blocks were asked for in a window that would fold them away. */
  setPaletteNamesByHand: (asked: boolean) => void
  /** Says whether the whole map was asked for in a window that would keep it a rail. */
  setMapByHand: (asked: boolean) => void
  /** Notes that a block type was used, so it is offered first next time. */
  noteUsed: (type: string) => void
  setQuickAdd: (request: QuickAdd | null) => void
  setExporting: (open: boolean) => void
  setComparing: (open: boolean, mode?: 'diagrams' | 'deployed') => void
  setTidying: (open: boolean) => void
  setDescribing: (open: boolean) => void
  /** Opens and shuts the choosing of a new place for a diagram. */
  setMovingInto: (movingInto: { childId: string } | null) => void
  setMigrationReport: (report: { at: number; report: MigrationReport } | null) => void
  setCustomBlocks: (open: boolean) => void
  setSequencing: (open: boolean) => void
  setChecking: (open: boolean) => void
  /** Chooses a policy to check the drawing against, or leaves it out. Its findings follow. */
  setCheckedPolicies: (ids: readonly string[]) => void
  /** Adds policies read from a file or an address, already chosen. */
  setImportedPolicies: (policies: readonly Policy[]) => void
  /** Says why a check is not for this drawing. No reason given: it is not put aside. */
  setPolicyAside: (key: string, reason: string) => void
  setSharing: (open: boolean) => void
  /** Opens or closes the Library. */
  setLibrary: (open: boolean) => void
  /** Says how many watched links have something not seen. */
  setUnseenWatched: (count: number) => void
  setDriveSaving: (open: boolean) => void
  setPublishing: (open: boolean) => void
  setLinkSettings: (row: { id: string; mode: 'team' | 'link'; title: string; expiresAt: string } | null) => void
  setDragging: (type: string | null) => void
  setGroupOver: (id: string | null) => void
  setDragged: (ids: readonly string[]) => void
  setLayersShown: (shown: boolean) => void
  setLayerFocus: (id: string | null) => void
  setRemoving: (request: { nodes: string[]; edges: string[] } | null) => void
  setDeleting: (request: DeleteRequest | null) => void
  setStaleTab: (staleTab: { name: string; deleted: boolean } | null) => void
  setShowRequest: (ids: readonly string[] | null) => void
  setFocusRequest: (request: { diagramId: string; blockId: string } | null) => void
  setFlow: (id: string | null) => void
  setStep: (id: string | null) => void
  setRecording: (on: boolean) => void
  setRecordingContext: (context: RecordingContext | null) => void
  setDetail: (request: DetailRequest | null) => void
  setPresenting: (presenting: Presentation | null) => void
  setTips: (shown: boolean) => void
  setFollowCamera: (on: boolean) => void
  setLegendShown: (shown: boolean) => void
  setAuthor: (author: string) => void
  setLegendInExport: (on: boolean) => void
  setMiniMapShown: (shown: boolean) => void
  /** Says whether the view goes on showing the whole diagram as the canvas changes size. */
  setViewFollows: (follows: boolean) => void
  setReviewOpen: (keys: readonly string[]) => void
  /** Chooses what the review looks at. The choice is kept while the questions of the system are followed. */
  setReviewScope: (scope: ReviewScope) => void
  setReviewFocus: (focus: ReviewFocus | null) => void
  /** Lists the questions of a badge beside it: the pointer has come to rest on it, or the keys have reached it. */
  restOnBadge: (target: string, anchor: Element) => void
  /** Ends that list: the pointer has left the badge, or the keys have moved on. The list of another badge is left alone. */
  leaveBadge: (target: string) => void
  /** The card of a marker shows: the pointer has come to rest on it, or its block's Space key or a long press asked. */
  restOnMarker: (block: string) => void
  /** Ends that card: the pointer has left, or Esc, a press away or the marker itself closed it. Another marker's card is left alone. */
  leaveMarker: (block: string) => void
  /**
   * Shows the review at what a badge on the canvas is about, as `showReview` shows it, and picks that block or connection
   * out with the tab kept. The cards it stands for are opened and marked.
   */
  showQuestions: (target: BadgeTarget, keys: readonly string[], byKeys?: boolean) => void
  /** A message that is already on show is not put on show again: the one that came later takes its place. */
  toast: (tone: Tone, message: string, options?: { detail?: string; action?: Toast['action']; stays?: boolean }) => void
  dismissToast: (id: number) => void
  /** Takes away every message but those about the browser itself. Another diagram is going on screen: what was said about this one goes with it. */
  clearToasts: () => void
  /** Marks a challenge as cleared. Says whether it was not already marked. */
  markCleared: (id: string) => boolean
}

let nextToastId = 1

export const useUi = create<UiState>()((set, get) => ({
  selected: { nodes: [], edges: [] },
  tab: 'review',
  paletteOpen: true,
  panelOpen: true,
  panelsBeforeHide: null,
  panelsChosen: { palette: false, panel: false },
  theme: 'system',
  morePage: null,
  renaming: null,
  tool: 'select',
  contextMenu: null,
  linkFrom: null,
  saved: 'idle',
  paletteTab: 'blocks',
  searchOpen: false,
  tour: null,
  tourOffered: false,
  seenDiagrams: [],
  mapFolded: {},
  paletteCompact: false,
  paletteNamesByHand: false,
  mapByHand: false,
  paletteNarrowRail: false,
  recent: [],
  quickAdd: null,
  exporting: false,
  comparing: false,
  compareMode: 'diagrams',
  tidying: false,
  describing: false,
  movingInto: null,
  movingIntoPicked: null,
  migrationReport: null,
  customBlocks: false,
  sequencing: false,
  checking: false,
  checkedPolicies: [],
  importedPolicies: [],
  policyAside: {},
  sharing: false,
  library: false,
  unseenWatched: 0,
  driveSaving: false,
  publishing: false,
  linkSettings: null,
  dragging: null,
  groupOver: null,
  dragged: [],
  layersShown: true,
  layerFocus: null,
  removing: null,
  deleting: null,
  staleTab: null,
  showRequest: null,
  focusRequest: null,
  flowId: null,
  stepId: null,
  recording: false,
  recordingContext: null,
  detail: null,
  viewOnly: false,
  viewOnlyChosen: false,
  presenting: null,
  tips: false,
  followCamera: true,
  legendShown: false,
  author: '',
  legendInExport: true,
  miniMapShown: false,
  viewFollows: true,
  reviewOpen: [],
  reviewScope: 'diagram',
  reviewFocus: null,
  questionTip: null,
  peekBlock: null,
  toasts: [],
  cleared: [],

  select: (selection, options) =>
    set((state) => {
      const picked = { nodes: selection.nodes ?? [], edges: selection.edges ?? [] }
      // Clearing the selection is not picking something, so it leaves the tab alone.
      const keepTab = options?.keepTab || (picked.nodes.length === 0 && picked.edges.length === 0)
      // A block that is no longer selected is no longer being renamed.
      const renaming = picked.nodes.includes(state.renaming ?? '') ? state.renaming : null
      return { selected: picked, tab: keepTab ? state.tab : 'properties', renaming }
    }),
  setSelected: (kind, id, selected) =>
    set((state) => {
      const others = state.selected[kind].filter((selectedId) => selectedId !== id)
      return { selected: { ...state.selected, [kind]: selected ? [...others, id] : others }, tab: selected ? 'properties' : state.tab }
    }),
  setTab: (tab) => set({ tab }),
  togglePalette: () => set((state) => ({ paletteOpen: !state.paletteOpen, panelsChosen: { ...state.panelsChosen, palette: true } })),
  togglePanel: () => set((state) => ({ panelOpen: !state.panelOpen, panelsChosen: { ...state.panelsChosen, panel: true } })),
  showReview: () =>
    set((state) => ({ panelOpen: true, tab: 'review', panelsChosen: state.panelOpen ? state.panelsChosen : { ...state.panelsChosen, panel: true } })),
  toggleAllPanels: () =>
    set((state) => {
      const chosen = { palette: true, panel: true }
      if (state.paletteOpen || state.panelOpen) {
        return { paletteOpen: false, panelOpen: false, panelsBeforeHide: { paletteOpen: state.paletteOpen, panelOpen: state.panelOpen }, panelsChosen: chosen }
      }
      const before = state.panelsBeforeHide ?? { paletteOpen: true, panelOpen: true }
      return { ...before, panelsBeforeHide: null, panelsChosen: chosen }
    }),
  followWindow: (narrow) =>
    set((state) => ({
      paletteOpen: state.panelsChosen.palette ? state.paletteOpen : !narrow,
      panelOpen: state.panelsChosen.panel ? state.panelOpen : !narrow,
    })),
  toggleViewOnly: () => set((state) => ({ viewOnly: !state.viewOnly, viewOnlyChosen: true })),
  followPhone: (phone) => set((state) => (state.viewOnlyChosen ? state : { viewOnly: phone })),
  setTheme: (theme) => set({ theme }),
  setMorePage: (morePage) => set({ morePage }),
  setRenaming: (renaming) => set({ renaming }),
  // Changing the tool gives up a link that was being drawn.
  setTool: (tool) => set((state) => ({ tool, linkFrom: tool === 'connect' ? state.linkFrom : null })),
  setLinkFrom: (linkFrom) => set({ linkFrom }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setSaved: (saved) => set({ saved }),
  togglePaletteCompact: () => set((state) => ({ paletteCompact: !state.paletteCompact })),
  togglePaletteNarrowRail: () => set((state) => ({ paletteNarrowRail: !state.paletteNarrowRail })),
  setPaletteTab: (paletteTab) => set({ paletteTab }),
  setSearchOpen: (searchOpen) => set((state) => ({ searchOpen: state.presenting ? false : searchOpen })),
  markSeen: (id) => set((state) => (state.seenDiagrams.includes(id) ? state : { seenDiagrams: [...state.seenDiagrams, id] })),
  // A system with nothing folded away is not named in what is kept at all, so only what folds is held.
  setMapFolded: (systemId, ids) =>
    set((state) => {
      const mapFolded = { ...state.mapFolded }
      if (ids.length === 0) delete mapFolded[systemId]
      else mapFolded[systemId] = [...ids]
      return { mapFolded }
    }),
  setPaletteNamesByHand: (paletteNamesByHand) => set({ paletteNamesByHand }),
  setMapByHand: (mapByHand) => set({ mapByHand }),
  noteUsed: (type) => set((state) => ({ recent: [type, ...state.recent.filter((used) => used !== type)].slice(0, RECENT_LIMIT) })),
  setQuickAdd: (quickAdd) => set({ quickAdd }),
  setExporting: (exporting) => set({ exporting }),
  setComparing: (comparing, mode) => set((state) => ({ comparing, compareMode: mode ?? (comparing ? state.compareMode : 'diagrams') })),
  setTidying: (tidying) => set({ tidying }),
  setDescribing: (describing) => set({ describing }),
  // A new choosing begins with no system picked: the one the choosing before it had picked says
  // nothing of this one.
  setMovingInto: (movingInto) => set({ movingInto, movingIntoPicked: null }),
  setMigrationReport: (migrationReport) => set({ migrationReport }),
  setCustomBlocks: (customBlocks) => set({ customBlocks }),
  setSequencing: (sequencing) => set({ sequencing }),
  setChecking: (checking) => set({ checking }),
  setCheckedPolicies: (checkedPolicies) => set({ checkedPolicies: [...checkedPolicies] }),
  setImportedPolicies: (importedPolicies) => set({ importedPolicies: [...importedPolicies] }),
  setPolicyAside: (key, reason) =>
    set((state) => {
      const aside = { ...state.policyAside }
      if (reason.trim() === '') delete aside[key]
      else aside[key] = reason.trim()
      return { policyAside: aside }
    }),
  setSharing: (sharing) => set({ sharing }),
  setLibrary: (library) => set({ library }),
  setUnseenWatched: (unseenWatched) => set({ unseenWatched }),
  setDriveSaving: (driveSaving) => set({ driveSaving }),
  setPublishing: (publishing) => set({ publishing }),
  setLinkSettings: (linkSettings) => set({ linkSettings }),
  setDragging: (type) => set({ dragging: type }),
  setGroupOver: (groupOver) => set({ groupOver }),
  setDragged: (dragged) => set({ dragged: [...dragged] }),
  setLayersShown: (layersShown) => set({ layersShown }),
  setLayerFocus: (layerFocus) => set({ layerFocus }),
  setRemoving: (removing) => set({ removing }),
  setDeleting: (deleting) => set({ deleting }),
  setStaleTab: (staleTab) => set({ staleTab }),
  setShowRequest: (showRequest) => set({ showRequest }),
  setFocusRequest: (focusRequest) => set({ focusRequest }),
  // Another flow open means no step of the old one is chosen, and nothing is being recorded into it.
  setFlow: (id) => set({ flowId: id, stepId: null, recording: false, recordingContext: null }),
  setStep: (id) => set({ stepId: id }),
  setRecording: (on) => set((state) => ({ recording: on, recordingContext: on ? state.recordingContext : null })),
  setRecordingContext: (recordingContext) => set({ recordingContext }),
  setDetail: (detail) => set({ detail }),
  setPresenting: (presenting) => set({ presenting }),
  setTips: (tips) => set({ tips }),
  setFollowCamera: (on) => set({ followCamera: on }),
  setLegendShown: (legendShown) => set({ legendShown }),
  setAuthor: (author) => set({ author }),
  setLegendInExport: (legendInExport) => set({ legendInExport }),
  setMiniMapShown: (miniMapShown) => set({ miniMapShown }),
  setViewFollows: (viewFollows) => set({ viewFollows }),
  setReviewOpen: (reviewOpen) => set({ reviewOpen: [...reviewOpen] }),
  setReviewScope: (reviewScope) => set({ reviewScope }),
  setReviewFocus: (reviewFocus) => set({ reviewFocus }),
  restOnBadge: (target, anchor) => set({ questionTip: { target, anchor } }),
  leaveBadge: (target) => set((state) => ({ questionTip: state.questionTip?.target === target ? null : state.questionTip })),
  restOnMarker: (peekBlock) => set({ peekBlock }),
  leaveMarker: (block) => set((state) => ({ peekBlock: state.peekBlock === block ? null : state.peekBlock })),
  showQuestions: (target, keys, byKeys = false) =>
    set((state) => ({
      panelOpen: true,
      tab: 'review',
      panelsChosen: state.panelOpen ? state.panelsChosen : { ...state.panelsChosen, panel: true },
      selected: { nodes: 'node' in target ? [target.node] : [], edges: 'edge' in target ? [target.edge] : [] },
      reviewOpen: [...state.reviewOpen, ...keys.filter((key) => !state.reviewOpen.includes(key))],
      reviewFocus: { target: 'node' in target ? target.node : target.edge, keys: [...keys], byKeys, at: Date.now() },
    })),
  toast: (tone, message, options) =>
    set((state) => {
      const next: Toast = { id: nextToastId++, tone, message, ...options }
      // The same message, come again, stands in for the one before it: it keeps the earlier one's place and its time on screen
      // start again, and its action is the later one's.
      const earlier = state.toasts.findIndex((toast) => toast.tone === tone && toast.message === message && toast.detail === next.detail)
      if (earlier === -1) return { toasts: [...state.toasts, next] }
      return { toasts: state.toasts.map((toast, at) => (at === earlier ? { ...next, id: toast.id } : toast)) }
    }),
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  clearToasts: () => set((state) => ({ toasts: state.toasts.filter((toast) => toast.stays === true) })),
  markCleared: (id) => {
    if (get().cleared.includes(id)) return false
    set((state) => ({ cleared: [...state.cleared, id] }))
    return true
  },
}))
