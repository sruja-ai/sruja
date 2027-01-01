import type { StateCreator } from 'zustand'
import type { UiState } from './ui.ts'

/*
 * The Flows tab: the scenario it has open, the step chosen there, and the recording of a walk into
 * that scenario, across the diagrams its blocks open. What the recording writes is recording.ts's.
 */

/** One diagram entered while recording a scenario, and the block whose marker opened it. */
export type RecordingVisit = { diagramId: string; diagramName: string; blockId: string }

/** Where a multi-level recording started and the diagrams currently entered. */
export type RecordingContext = {
  homeId: string
  homeName: string
  flowId: string
  stack: readonly RecordingVisit[]
}

export type FlowsSlice = {
  /** The flow open in the Flows tab, and the step chosen there, if any. The canvas shows that step. */
  flowId: string | null
  stepId: string | null
  /** Whether clicks on the canvas add steps to the open flow. */
  recording: boolean
  /** Where a cross-diagram recording started and the nested diagrams entered, or null when at home. */
  recordingContext: RecordingContext | null

  setFlow: (id: string | null) => void
  setStep: (id: string | null) => void
  startRecording: (flowId: string) => void
  setRecording: (on: boolean) => void
  setRecordingContext: (context: RecordingContext | null) => void
}

export const createFlowsSlice: StateCreator<UiState, [], [], FlowsSlice> = (set) => ({
  flowId: null,
  stepId: null,
  recording: false,
  recordingContext: null,

  // Another flow open means no step of the old one is chosen, and nothing is being recorded into it.
  setFlow: (id) => set({ flowId: id, stepId: null, recording: false, recordingContext: null }),
  setStep: (id) => set({ stepId: id }),
  // Bind a new recording to the visible scenario, even after undo removed the old selection.
  startRecording: (flowId) => set((state) => ({
    flowId, stepId: state.flowId === flowId ? state.stepId : null, recording: true,
    recordingContext: state.recording ? state.recordingContext : null,
  })),
  setRecording: (on) => set((state) => ({ recording: on, recordingContext: on ? state.recordingContext : null })),
  setRecordingContext: (recordingContext) => set({ recordingContext }),
})
