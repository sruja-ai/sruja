import { useEffect } from 'react'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { stepHoldMs } from '../model/playback.ts'
import { cameraTime, goToStep, sameTalk, stageWhileAway, stepPresentation, stepsAskedSoFar } from './playback.ts'
import type { Stage } from './playback.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * Play and pause: whether the talk advances by itself. How long a step stays is the model's (stepHoldMs); the
 * timer that moves the talk on is useAutoPlay's.
 */

/** Sets whether the talk on screen advances by itself. Nothing changes while no talk is on. */
export function setAutoPlaying(playing: boolean): void {
  const { presenting, setPresenting } = useUi.getState()
  if (!presenting) return
  setPresenting({ ...presenting, playing })
}

/** The restart asked for by Play at the end while its first step is on its way. Play again meanwhile plays it off. */
let pendingRestart: symbol | null = null

/**
 * Starts or pauses the talk. At the end of the flow, where there is nothing left to advance to, the talk starts
 * again from the first step and plays. The promise settles once a restart has landed; starting and pausing settle at once.
 */
export function toggleAutoPlay(): Promise<void> {
  const presenting = useUi.getState().presenting
  if (!presenting) return Promise.resolve()
  if (presenting.playing) {
    setAutoPlaying(false)
    return Promise.resolve()
  }
  if (pendingRestart !== null) {
    pendingRestart = null
    return Promise.resolve()
  }
  const model = useDiagram.getState().model
  const flow = flowsOf(model).find((own) => own.id === presenting.flowId)
  const steps = presenting.away ? presenting.away.steps : flow ? stepsOf(model, flow) : null
  // At the end of the flow the talk starts again from the first step, and plays once that step is on screen. It is never set
  // playing on the end itself: the bar would draw the end once more while a diagram is being opened, and stop the talk there.
  if (steps && presenting.index >= steps.length) {
    const intent = Symbol('restart')
    pendingRestart = intent
    // A tab hidden while the first step opens loses the restart: the talk does not start in a tab nobody is looking at,
    // then or when the tab is shown again.
    const onPage = typeof document !== 'undefined'
    const hidden = () => {
      if (document.visibilityState === 'hidden') pendingRestart = null
    }
    if (onPage) document.addEventListener('visibilitychange', hidden)
    const moving = goToStep(0)
    const asked = stepsAskedSoFar()
    return moving.then(() => {
      if (onPage) document.removeEventListener('visibilitychange', hidden)
      if (pendingRestart !== intent) return
      pendingRestart = null
      // The reader may have stepped by hand or chosen another scenario while the first step was opening: the talk then stays paused.
      if (stepsAskedSoFar() !== asked) return
      const now = useUi.getState().presenting
      if (now && sameTalk(presenting, now)) setAutoPlaying(true)
    })
  }
  setAutoPlaying(true)
  return Promise.resolve()
}

/** The camera's longest move to a step, as usePresentationCamera asks for it: a step's hold starts once the view has landed on it. */
export const STEP_CAMERA_MS = 450

/**
 * Moves the talk on by itself while it plays: one timer per step on show, for the camera's move and the step's
 * hold. Paused, with no talk on, or past the last step, nothing is armed. A hidden tab pauses the talk, which then
 * stays paused until the reader plays it again.
 */
export function useAutoPlay(stage: Stage | null): void {
  const presenting = useUi((state) => state.presenting)
  const playing = presenting?.playing === true
  // In a diagram the talk went into, the step is read as the bar reads it: over the whole of that diagram.
  const shown = stage ?? (presenting?.away ? stageWhileAway(presenting) : null)

  useEffect(() => {
    if (!playing) return
    const hidden = () => {
      if (document.visibilityState === 'hidden') setAutoPlaying(false)
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [playing])

  useEffect(() => {
    if (!playing || !shown) return
    // Past the last step the whole diagram is shown, and the talk stops there.
    if (shown.frame.step === undefined) return setAutoPlaying(false)
    const timer = setTimeout(() => {
      // The reader may have paused between the timer being armed and the view catching up.
      if (useUi.getState().presenting?.playing) void stepPresentation('next', { keepPlaying: true })
    }, (shown.frame.step.scene ? 0 : cameraTime(STEP_CAMERA_MS)) + stepHoldMs(shown.frame))
    return () => clearTimeout(timer)
  }, [playing, shown])
}
