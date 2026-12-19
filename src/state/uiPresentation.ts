import type { StateCreator } from 'zustand'
import type { Step } from '../model/types.ts'
import type { Stop } from '../io/storage.ts'
import type { UiState } from './ui.ts'

/*
 * The presentation: the flow being talked to the room, and where it has gone from its own diagram.
 * Nothing about it is saved or undone; the talk itself is playback.ts's.
 */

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

/**
 * A flow being presented: which one, and which step is on screen, from 0. `stayed` is a step marked to go into another
 * diagram by itself, from which the presenter has brought the talk back: it does not go in again while the presentation
 * stays on it.
 */
export type Presentation = {
  flowId: string
  index: number
  away: Away | null
  stayed?: number
  /** The editor before playback, independent of whichever step is currently on screen. */
  origin?: { diagramId: string; trail: Stop[] } & Pick<UiState, 'selected' | 'tab' | 'flowId' | 'stepId' | 'overview'>
}

export type PresentationSlice = {
  /** The flow being presented. Nothing about it is saved or undone. */
  presenting: Presentation | null
  setPresenting: (presenting: Presentation | null) => void
}

export const createPresentationSlice: StateCreator<UiState, [], [], PresentationSlice> = (set) => ({
  presenting: null,
  setPresenting: (presenting) => set({ presenting }),
})
