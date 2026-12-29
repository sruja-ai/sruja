import { rememberMarks } from './reviewMarks.ts'
import type { StateCreator } from 'zustand'
import type { Question } from '../rules/engine.ts'
import type { UiState } from './ui.ts'
import { toastsWhileInspecting } from './uiToasts.ts'

/*
 * The review: what it has open, what it looks at, and what a badge on the canvas was pressed for —
 * with the badge's question tip and a marker's peek card beside it. Opening the review reaches into
 * the panels and selection slices, as the picking of a block does.
 */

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

/**
 * The card the review left from, when something asked of the review put it away or went over to another tab: a press on a
 * card that showed what it is about, or a way followed to the properties. Coming back to the review lands on the question
 * it left where that is still asked as it was; where a change made in between cleared it, on the card after it, saying
 * what became of the question. Nothing saved carries it: a reload starts clean.
 */
export type ReviewReturn = {
  /** The card's key on screen, as its element carries it. */
  key: string
  /** The card's words, said again where the question is no longer asked. */
  question: string
  /**
   * The one finding the way was followed for: the card's own, or one row of it. Known by the key a finding is known by,
   * with what it is about. The card may go on asking its question of other things, so it is this that is followed.
   */
  followed: { key: string; about: string }
  /** The open cards as they stood, in the order they were read: where the question is gone and its card with it, the review lands on the one after it. */
  order: readonly string[]
  /** True when the card left behind was a violated CI-blocking invariant, so clearing it can announce the gate is clear even with no open findings left. */
  blocking?: boolean
}

/** Where a card of the review stands: among the open questions, the put aside, or the answered. */
export type ReviewSection = 'open' | 'aside' | 'answered'

/**
 * What became of the question the review left from, where the review does not land on that card as it was. Said in the
 * review once the way back has landed, for as long as it holds and the review stays on screen.
 */
export type ReturnAccount =
  /** The question is asked again in another form: at another strength, kind or reason. Said in the card that asks it now. */
  | { kind: 'changed'; followed: string; landed: string; section: ReviewSection }
  /**
   * The question is no longer asked. `stood` says where it stood beside the card landed on: before or after it; `here`
   * where its own card goes on asking it of another thing, and says so in itself; `none` where its place among the open
   * cards is not known, or nothing is left to land on.
   */
  | { kind: 'cleared'; followed: string; landed: string | null; section: ReviewSection | null; stood: 'before' | 'after' | 'here' | 'none'; question: string; about: string; blocking?: boolean }

/** What the review looks at: the diagram on screen, or the whole system it belongs to. */
export type ReviewScope = 'diagram' | 'system'

/** Which review lens is active: all questions together, or conceptual questions with deployment assumptions grouped separately. */
export type ReviewView = 'full' | 'conceptual'

/** The cards of the review on screen now, by the section each stands in. */
export type ReviewCards = Record<ReviewSection, readonly Question[]>

/** The connection whose quiet decision marker's explanation popover is open. Only one at a time. */
export type DecisionPopoverState = { edgeId: string; anchor: Element }

/** Saved connection and viewport so "View decision" can return to the exact same edge and zoom level. */
export type DecisionEdgeReturn = {
  edgeId: string
  from: string
  to: string
  viewport: { x: number; y: number; zoom: number }
  requested?: boolean
}

export type ReviewSlice = {
  /** The questions in the review whose list of blocks is open, by their key. Choosing a block opens its properties, so the list is kept for when the review is come back to. */
  reviewOpen: readonly string[]
  /** What the review looks at: the diagram on screen, or every diagram of the system it belongs to. */
  reviewScope: ReviewScope
  /** Whether questions about running the system are shown inline (`full`, All questions) or folded in their own group (`conceptual`, Design only). */
  reviewView: ReviewView
  /** Whether the group of questions about running the system is expanded in the Design only view. */
  reviewDeploymentOpen: boolean
  /** What the review is marking, from a badge pressed on the canvas, while the mark lasts. */
  reviewFocus: ReviewFocus | null
  /**
   * The card the review left from, when something asked of the review put it away or went over to another tab: a press on
   * a card that showed what it is about, or a way followed to the properties. Coming back lands on it, and the word is
   * taken once the review has landed.
   */
  reviewReturn: ReviewReturn | null
  /** What is said of the question the review left from once the way back has landed elsewhere, for as long as the review stays on screen. */
  reviewAccount: ReturnAccount | null
  /**
   * The answers being written, by the key a comment is kept under. They belong to the diagram the review looks at: where
   * another diagram takes the screen they are given up with the way back, and where their question is gone they are
   * pruned. The review of a phone covers the canvas, so showing what a card is about puts the review away, and with it
   * the card that holds the words: they are kept here, so the person comes back to what they wrote, and nothing is lost
   * without warning. They are never saved with the diagram — a reload starts clean.
   */
  reviewDrafts: Record<string, { words: string; who: string; answering: boolean }>
  /** The badge the pointer rests on or the keys hold, for its questions to be listed beside it. */
  questionTip: BadgeHover | null
  /** The block whose marker's card is showing, from a rest of the pointer, the Space key or a long press. One at a time. */
  peekBlock: string | null
  /** The connection whose decision explanation popover is open. At most one at a time so popovers never stack. */
  decisionPopover: DecisionPopoverState | null
  /** Saved edge and viewport while viewing a decision's rationale and history from its canvas marker. */
  decisionEdgeReturn: DecisionEdgeReturn | null

  setReviewOpen: (keys: readonly string[]) => void
  /** Chooses what the review looks at. The choice is kept while the questions of the system are followed. */
  setReviewScope: (scope: ReviewScope) => void
  /** Switches between the All questions and Design only views without altering model data, answers, or enabled rules. */
  setReviewView: (view: ReviewView) => void
  /** Expands or collapses the group of questions about running the system. */
  setReviewDeploymentOpen: (open: boolean) => void
  setReviewFocus: (focus: ReviewFocus | null) => void
  setReviewReturn: (left: ReviewReturn | null) => void
  /** Says what became of the question the review left from, or takes the words away: when the review is left. */
  setReviewAccount: (account: ReturnAccount | null) => void
  /** Keeps or gives up the words of one answer being written. */
  setReviewDraft: (key: string, draft: { words: string; who: string; answering: boolean } | undefined) => void
  /** Gives every kept answer up at once, with the way back and what it said: all three belong to the diagram the review looks at. */
  clearReviewDrafts: () => void
  /** Gives up the words of questions that are no longer on the review, so nothing is kept with nobody to go back to. */
  pruneReviewDrafts: (live: ReadonlySet<string>) => void
  /** Lists the questions of a badge beside it: the pointer has come to rest on it, or the keys have reached it. */
  restOnBadge: (target: string, anchor: Element) => void
  /** Ends that list: the pointer has left the badge, or the keys have moved on. The list of another badge is left alone. */
  leaveBadge: (target: string) => void
  /** The card of a marker shows: the pointer has come to rest on it, or its block's Space key or a long press asked. */
  restOnMarker: (block: string) => void
  /** Ends that card: the pointer has left, or Esc, a press away or the marker itself closed it. Another marker's card is left alone. */
  leaveMarker: (block: string) => void
  /** Opens or toggles the anchored decision explanation for one edge. Never stacks popovers. */
  openDecisionPopover: (edgeId: string, anchor: Element) => void
  /** Hides the decision explanation only. Never waives a decision, changes focus, or triggers an agent. */
  closeDecisionPopover: (edgeId?: string) => void
  /** Records or clears the edge and viewport to return to after following View decision. */
  setDecisionEdgeReturn: (target: DecisionEdgeReturn | null) => void
  /** Requests Canvas to restore the saved edge and zoom level. */
  requestDecisionEdgeReturn: () => void
  /**
   * Shows the review at what a badge on the canvas is about, as `showReview` shows it, and picks that block or connection
   * out with the tab kept. The cards it stands for are opened and marked. Use `openPanel: false` to keep a compact
   * review drawer closed while highlighting the target on the diagram.
   */
  showQuestions: (target: BadgeTarget, keys: readonly string[], byKeys?: boolean, options?: { openPanel?: boolean }) => void
}

export const createReviewSlice: StateCreator<UiState, [], [], ReviewSlice> = (set) => ({
  reviewOpen: [],
  reviewScope: 'diagram',
  reviewView: 'full',
  reviewDeploymentOpen: false,
  reviewFocus: null,
  reviewReturn: null,
  reviewAccount: null,
  reviewDrafts: {},
  questionTip: null,
  peekBlock: null,
  decisionPopover: null,
  decisionEdgeReturn: null,

  setReviewOpen: (reviewOpen) => set({ reviewOpen: [...reviewOpen] }),
  setReviewScope: (reviewScope) => set({ reviewScope }),
  setReviewView: (reviewView) => set({ reviewView }),
  setReviewDeploymentOpen: (reviewDeploymentOpen) => set({ reviewDeploymentOpen }),
  setReviewFocus: (reviewFocus) => set({ reviewFocus }),
  setReviewReturn: (reviewReturn) => set({ reviewReturn }),
  setReviewAccount: (reviewAccount) => set({ reviewAccount }),
  setReviewDraft: (key, draft) =>
    set((state) => {
      const reviewDrafts = { ...state.reviewDrafts }
      if (draft === undefined) delete reviewDrafts[key]
      else reviewDrafts[key] = draft
      return { reviewDrafts }
    }),
  clearReviewDrafts: () => set({ reviewDrafts: {}, reviewReturn: null, reviewAccount: null, decisionPopover: null, decisionEdgeReturn: null }),
  pruneReviewDrafts: (live) =>
    set((state) => {
      const gone = Object.keys(state.reviewDrafts).filter((key) => !live.has(key))
      if (gone.length === 0) return {}
      const reviewDrafts = { ...state.reviewDrafts }
      for (const key of gone) delete reviewDrafts[key]
      return { reviewDrafts }
    }),
  restOnBadge: (target, anchor) => set({ questionTip: { target, anchor } }),
  leaveBadge: (target) => set((state) => ({ questionTip: state.questionTip?.target === target ? null : state.questionTip })),
  restOnMarker: (peekBlock) => set({ peekBlock }),
  leaveMarker: (block) => set((state) => ({ peekBlock: state.peekBlock === block ? null : state.peekBlock })),
  openDecisionPopover: (edgeId, anchor) =>
    set((state) => ({
      decisionPopover: state.decisionPopover?.edgeId === edgeId ? null : { edgeId, anchor },
      toasts: state.decisionPopover?.edgeId === edgeId ? state.toasts : toastsWhileInspecting(state.toasts),
    })),
  closeDecisionPopover: (edgeId) =>
    set((state) => ({
      decisionPopover: edgeId === undefined || state.decisionPopover?.edgeId === edgeId ? null : state.decisionPopover,
    })),
  setDecisionEdgeReturn: (decisionEdgeReturn) => set({ decisionEdgeReturn }),
  requestDecisionEdgeReturn: () =>
    set((state) => ({
      decisionEdgeReturn: state.decisionEdgeReturn ? { ...state.decisionEdgeReturn, requested: true } : null,
    })),
  showQuestions: (target, keys, byKeys = false, options) =>
    set((state) => {
      const openPanel = options?.openPanel ?? true
      const picked = { nodes: 'node' in target ? [target.node] : [], edges: 'edge' in target ? [target.edge] : [] }
      const clearPreviews = !openPanel && state.presenting === null && !state.recording
      return {
        panelOpen: openPanel,
        ...rememberMarks(true),
        reviewMarksFromLink: false,
        tab: 'review',
        panelsChosen: openPanel && !state.panelOpen ? { ...state.panelsChosen, panel: true } : state.panelsChosen,
        selected: picked,
        ...(!openPanel ? { reviewSelection: picked } : {}),
        ...(clearPreviews ? { stepId: null, layerFocus: null } : {}),
        reviewOpen: [...state.reviewOpen, ...keys.filter((key) => !state.reviewOpen.includes(key))],
        reviewFocus: { target: 'node' in target ? target.node : target.edge, keys: [...keys], byKeys, at: Date.now() },
        toasts: toastsWhileInspecting(state.toasts),
      }
    }),
})
