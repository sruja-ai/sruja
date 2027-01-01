import type { StateCreator } from 'zustand'
import type { ComparisonMarks } from '../canvas/comparisonMarks.ts'
import type { Design } from '../io/drawingDifferences.ts'
import type { Point } from '../model/ops.ts'
import type { AnchorSide } from '../model/types.ts'
import type { SnapGuide } from '../canvas/snapGuides.ts'
import type { UiState } from './ui.ts'

/*
 * The canvas surface: the tool over it, the box being added on it, the blocks being dragged across
 * it, its layers and its view-friendly ways, and the requests to bring something drawn into view.
 */

/** What the pointer does on the canvas. */
export type Tool = 'select' | 'hand' | 'connect' | 'box'

/** A menu opened with a right click: where on the screen, and on what. */
export type ContextMenu = { x: number; y: number; target: 'node' | 'edge' | 'pane' }

/** The quick-add box on the canvas: where it sits on screen, what is typed, and where the block goes. */
export type QuickAdd = {
  /** Start with a name. The slash shortcut and connection dot open the catalogue directly. */
  sketch?: boolean
  /** A manual palette drop keeps its exact location until the name is confirmed. */
  droppedType?: string
  /** Keyboard and Add button only. Explicit drops keep their chosen location. */
  preferFrame?: boolean
  /** Center the search box on the empty canvas instead of anchoring it to a click. */
  fromEmptyCanvas?: boolean
  x: number
  y: number
  query: string
  /** Where the block should land, in canvas units. Its centre goes there. */
  placeAt?: Point
  /** A block to join the new one to, from that one to this. With no point to land on, the new block lands beside it. */
  connectFrom?: string
  /** Optional port side the user started from when opening Quick Add from a directional handle or wire drop. */
  connectFromSide?: AnchorSide
  /** The dot's click: the box opens on the blocks already on the drawing, since joining one of them is what was asked. */
  askExisting?: boolean
}

/** Temporary delivery labels stay with the two drawings the reader assessed. */
export type PlanLabel = { key: string; item: string; status: string }

/** The design whose differences are marked on the open diagram, as it was read when the comparison was made. */
export type ShownComparison = {
  openRole?: 'current' | 'target'
  plan?: { other: Design['model']; base: Design['model']; labels: readonly PlanLabel[] }
  otherId: string
  otherName: string
  marksFor: (mine: Design) => ComparisonMarks
}

/** A block for the canvas to bring into view once its diagram is drawn. */
export type FocusRequest = {
  diagramId: string
  blockId: string
  /** The blocks to show, for a move made only to look: it is not saved as the view of the diagram. */
  look?: readonly string[]
  /** Whether the block takes the keyboard focus. */
  takesFocus?: boolean
}

export type CanvasSlice = {
  /** The block whose name is being typed on the canvas, if any. */
  renaming: string | null
  /** The connection whose label is being typed inline on the canvas, if any. */
  renamingEdge: string | null
  tool: Tool
  contextMenu: ContextMenu | null
  /** With the connect tool, the block a link is being drawn from after it was clicked. */
  linkFrom: string | null
  quickAdd: QuickAdd | null
  /** The block type being dragged from the palette, if any. */
  dragging: string | null
  /** The group a dragged block will land in, if any, so that group can be lit up. */
  groupOver: string | null
  /** The connection just made, lit for a moment so the eye finds it, or none. */
  flashEdge: string | null
  /** The blocks being dragged on the canvas just now. */
  dragged: string[]
  /** Alignment guide lines shown while dragging blocks. */
  snapGuides: SnapGuide[]
  /** Whether the bands of the diagram's layers are drawn. */
  layersShown: boolean
  /** The layer being highlighted: everything else on the canvas is dimmed while one is named. */
  layerFocus: string | null
  /** The comparison marked on the canvas, if any. It belongs to the open diagram and ends when another one opens. */
  comparisonShown: ShownComparison | null
  /** Blocks a change has just moved. The canvas brings them into view when any of them is off screen. */
  showRequest: readonly string[] | null
  /** A block chosen from search or "Appears in", waiting for the canvas to draw it and bring it into view. */
  focusRequest: FocusRequest | null
  /** Whether the canvas is in view-friendly mode (pan, zoom, inspect, review, play flows without dragging blocks). Defaults to on below 600px. */
  viewOnly: boolean
  /** Whether a proposal preview holds edits while its ghosts are on the canvas, apart from view-friendly mode. */
  previewLock: boolean
  /** Whether the person toggled view-friendly mode by hand: once chosen, resizing the window leaves it alone. */
  viewOnlyChosen: boolean
  /** Whether the view moves to each step while presenting. */
  followCamera: boolean
  /** Whether the tips for getting started stand over the canvas. Shown on a first visit, until they are put away. */
  tips: boolean
  /** Whether the key to the diagram is shown on the canvas. Asked for from the status bar, not remembered across visits, and never the reason for a view to move. */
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

  setRenaming: (id: string | null) => void
  setRenamingEdge: (id: string | null) => void
  setTool: (tool: Tool) => void
  setLinkFrom: (id: string | null) => void
  setContextMenu: (menu: ContextMenu | null) => void
  setQuickAdd: (request: QuickAdd | null) => void
  setDragging: (type: string | null) => void
  setGroupOver: (id: string | null) => void
  setFlashEdge: (id: string | null) => void
  setDragged: (ids: readonly string[]) => void
  setSnapGuides: (guides: SnapGuide[]) => void
  setLayersShown: (shown: boolean) => void
  setLayerFocus: (id: string | null) => void
  /** Marks a comparison on the canvas in place of a highlighted layer, a previewed step or a Review jump. Null ends it. */
  setComparisonShown: (comparison: ShownComparison | null) => void
  setShowRequest: (ids: readonly string[] | null) => void
  setFocusRequest: (request: FocusRequest | null) => void
  /** Switches view-friendly mode on or off by hand, overriding the phone-size default for this visit. */
  toggleViewOnly: () => void
  /** Holds or releases edits while a proposal preview is on the canvas, touching nothing else. */
  setPreviewLock: (locked: boolean) => void
  /** Sets view-friendly mode to match whether the window is phone-sized, until the person toggles it by hand. */
  followPhone: (phone: boolean) => void
  setTips: (shown: boolean) => void
  setFollowCamera: (on: boolean) => void
  setLegendShown: (shown: boolean) => void
  setAuthor: (author: string) => void
  setLegendInExport: (on: boolean) => void
  setMiniMapShown: (shown: boolean) => void
  /** Says whether the view goes on showing the whole diagram as the canvas changes size. */
  setViewFollows: (follows: boolean) => void
}

/** The timer that dims the light on the connection just made, so a new light can replace it cleanly. */
let flashTimer: ReturnType<typeof setTimeout> | null = null

export const createCanvasSlice: StateCreator<UiState, [], [], CanvasSlice> = (set) => ({
  renaming: null,
  renamingEdge: null,
  tool: 'select',
  contextMenu: null,
  linkFrom: null,
  quickAdd: null,
  dragging: null,
  groupOver: null,
  flashEdge: null,
  dragged: [],
  snapGuides: [],
  layersShown: true,
  layerFocus: null,
  comparisonShown: null,
  showRequest: null,
  focusRequest: null,
  viewOnly: false,
  previewLock: false,
  viewOnlyChosen: false,
  followCamera: true,
  tips: false,
  legendShown: false,
  author: '',
  legendInExport: true,
  miniMapShown: false,
  viewFollows: true,

  setRenaming: (renaming) => set({ renaming }),
  setRenamingEdge: (renamingEdge) => set({ renamingEdge }),
  // Changing the tool gives up a link that was being drawn.
  setTool: (tool) => set((state) => ({ tool, linkFrom: tool === 'connect' ? state.linkFrom : null })),
  setLinkFrom: (linkFrom) => set({ linkFrom }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setQuickAdd: (quickAdd) => set({ quickAdd }),
  setDragging: (type) => set({ dragging: type }),
  setGroupOver: (groupOver) => set({ groupOver }),
  // The light goes out by itself, and a new light replaces the timer of the one before it, so a fast pair of joins cannot leave an old light burning.
  setFlashEdge: (id) => {
    if (flashTimer !== null) clearTimeout(flashTimer)
    flashTimer = id === null ? null : setTimeout(() => {
      flashTimer = null
      set({ flashEdge: null })
    }, 1200)
    set({ flashEdge: id })
  },
  setDragged: (dragged) => set({ dragged: [...dragged] }),
  setSnapGuides: (snapGuides) => set({ snapGuides }),
  setLayersShown: (layersShown) => set({ layersShown }),
  setLayerFocus: (layerFocus) => set({ layerFocus }),
  setComparisonShown: (comparisonShown) => set(comparisonShown ? { comparisonShown, layerFocus: null, stepId: null, reviewSelection: null } : { comparisonShown }),
  setShowRequest: (showRequest) => set({ showRequest }),
  setFocusRequest: (focusRequest) => set({ focusRequest }),
  toggleViewOnly: () => set((state) => ({ viewOnly: !state.viewOnly, viewOnlyChosen: true })),
  setPreviewLock: (locked) => set({ previewLock: locked }),
  followPhone: (phone) => set((state) => (state.viewOnlyChosen ? state : { viewOnly: phone })),
  setTips: (tips) => set({ tips }),
  setFollowCamera: (on) => set({ followCamera: on }),
  setLegendShown: (legendShown) => set({ legendShown }),
  setAuthor: (author) => set({ author }),
  setLegendInExport: (legendInExport) => set({ legendInExport }),
  setMiniMapShown: (miniMapShown) => set({ miniMapShown }),
  setViewFollows: (viewFollows) => set({ viewFollows }),
})
