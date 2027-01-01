import { create } from 'zustand'

/*
 * The walkthrough of a first review (#243): how far it is, and the diagram it opened. Nothing here outlives the page.
 * Whether its offer was put away is kept under `sruja:tips` (io/tips.ts); whether the offer is on show is `tips` in the
 * ui store, which the start-up sets.
 */

/** The steps of the walkthrough, in order. The last is not a step but what the bar says once the question is gone. */
export const WALKTHROUGH_STAGES = ['question', 'properties', 'timeout', 'done'] as const
export type WalkthroughStage = (typeof WALKTHROUGH_STAGES)[number]

type WalkthroughState = {
  /** Only the local copy opened from the homepage gets the one-change prompt. */
  quickReviewId: string | null
  /** The furthest step reached, as its place in `WALKTHROUGH_STAGES`. Null when no walkthrough is on. */
  at: number | null
  /** The diagram the walkthrough opened, so a step can bring the sample back when another is on screen. */
  sampleId: string | null
  /** The browser could not keep the sample, so the walkthrough could not start. */
  sampleRefused: boolean
  /** The walkthrough was asked for by name (More → Walkthrough), so its offer stands over any diagram until it is put away or taken. */
  askedFor: boolean
  /** The diagram opened as a sample, wherever it was opened from, so the bar offers over it by its id and never by reading a diagram's names. */
  openedSample: string | null
  /** Starts the walkthrough at its first step, on the diagram named. */
  start: (sampleId: string) => void
  /** Reaches a step. An earlier one is never gone back to. */
  reach: (stage: WalkthroughStage) => void
  refuseSample: () => void
  /** Ends the walkthrough, wherever it is. */
  end: () => void
  /** Notes that the walkthrough was asked for by name, in place of the homepage's one-change prompt. */
  ask: () => void
  /** Notes the open diagram as one opened as a sample. */
  noteSample: (id: string) => void
}

export const useWalkthrough = create<WalkthroughState>()((set) => ({
  quickReviewId: null,
  at: null,
  sampleId: null,
  sampleRefused: false,
  askedFor: false,
  openedSample: null,

  start: (sampleId) => set({ quickReviewId: null, at: 0, sampleId, sampleRefused: false, askedFor: false }),
  reach: (stage) =>
    set((state) => {
      if (state.at === null) return state
      // Remember the last instruction. Completion depends on the current timeout, which Undo can remove.
      const at = Math.max(state.at, WALKTHROUGH_STAGES.indexOf(stage === 'done' ? 'timeout' : stage))
      // A step already reached says nothing new, so the store is left as it was.
      return at === state.at ? state : { at }
    }),
  refuseSample: () => set({ sampleRefused: true }),
  end: () => set({ quickReviewId: null, at: null, sampleId: null, sampleRefused: false, askedFor: false }),
  // The homepage's one-change prompt gives way, since it has the bar while its diagram is on screen: the offer takes its place.
  ask: () => set({ askedFor: true, quickReviewId: null }),
  noteSample: (id) => set({ openedSample: id }),
}))
