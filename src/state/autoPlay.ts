import { flowsOf, stepsOf } from '../model/flows.ts'
import { goToStep } from './playback.ts'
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

/**
 * Starts or pauses the talk. At the end of the flow, where there is nothing left to advance to, the talk
 * starts again from the first step and plays.
 */
export function toggleAutoPlay(): void {
  const presenting = useUi.getState().presenting
  if (!presenting) return
  if (presenting.playing) return setAutoPlaying(false)
  setAutoPlaying(true)
  const flow = flowsOf(useDiagram.getState().model).find((own) => own.id === presenting.flowId)
  const steps = presenting.away ? presenting.away.steps : flow ? stepsOf(useDiagram.getState().model, flow) : null
  if (steps && presenting.index >= steps.length) void goToStep(0, { keepPlaying: true })
}
