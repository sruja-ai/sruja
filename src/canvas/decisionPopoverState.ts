import { create } from 'zustand'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { DecisionEdgeMarker } from './decisionEdgeStatus.ts'

export type DecisionMarkerBuilder = (model: Model, packs?: readonly PackManifest[]) => Map<string, DecisionEdgeMarker>

/*
 * Transient UI state for #1125's decision explanation popover and View-decision return target.
 * Kept in its own tiny store so `uiReview.ts` (inside the shared startup chunk) does not grow.
 */

export type DecisionPopoverState = { edgeId: string; anchor: Element }

export type DecisionEdgeReturn = {
  edgeId: string
  from: string
  to: string
  viewport: { x: number; y: number; zoom: number }
  requested?: boolean
}

type State = {
  popover: DecisionPopoverState | null
  edgeReturn: DecisionEdgeReturn | null
  builder: DecisionMarkerBuilder | null
  open: (edgeId: string, anchor: Element) => void
  close: (edgeId?: string) => void
  setReturn: (target: DecisionEdgeReturn | null) => void
  requestReturn: () => void
  setBuilder: (builder: DecisionMarkerBuilder) => void
}

export const useDecisionPopover = create<State>()((set) => ({
  popover: null,
  edgeReturn: null,
  builder: null,
  open: (edgeId, anchor) => set((state) => ({ popover: state.popover?.edgeId === edgeId ? null : { edgeId, anchor } })),
  close: (edgeId) => set((state) => ({ popover: edgeId === undefined || state.popover?.edgeId === edgeId ? null : state.popover })),
  setReturn: (edgeReturn) => set({ edgeReturn }),
  requestReturn: () => set((state) => ({ edgeReturn: state.edgeReturn ? { ...state.edgeReturn, requested: true } : null })),
  setBuilder: (builder) => set({ builder }),
}))
