import { core } from '../packs/core/manifest.ts'
import { examplesFor, openExample } from '../state/examples.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { putTheTipsAway, startANewSystem } from './tips.ts'

/** The offer, on a first visit. Nothing opens until the walkthrough is chosen. */
export const WALKTHROUGH_OFFER = 'New to Sruja? See how a review works: resolve one question in a small sample, step by step. Nothing opens until you choose it.'

/** The offer, once the browser could not keep the sample: the app cannot open a diagram of its own there. */
export const WALKTHROUGH_REFUSED = 'The sample could not be opened in this browser, so the walkthrough cannot start. You can still draw your own diagram on the canvas.'

/**
 * Opens the sample for the walkthrough, as any sample opens: as a diagram of its own beside what is kept, or in place of
 * an empty, unnamed one, never over a diagram with anything in it. Where the browser could not keep it, the bar says so.
 */
export async function startWalkthrough(): Promise<void> {
  // The core example alone, so that no pack is loaded for it.
  const [orders] = examplesFor([core])
  if (!orders) return
  const opened = await openExample(orders)
  if (opened === 'refused') {
    useWalkthrough.getState().refuseSample()
    return
  }
  // On show whatever the width of the window: the questions are what the sample is for.
  useUi.getState().showReview()
  useWalkthrough.getState().start(useDiagrams.getState().id)
}

/** Puts the walkthrough and its offer away for good: kept in the browser, and off the canvas. */
export function putTheWalkthroughAway(): void {
  putTheTipsAway()
  useWalkthrough.getState().end()
}

/** Starts a blank system of the person's own once the walkthrough is done, keeping the sample, and puts both away for good. */
export async function startOwnDiagramAfterWalkthrough(): Promise<void> {
  // A phone starts with the diagram only looked at, and nothing is started in that mode: starting one of your own is the switch to drawing.
  const ui = useUi.getState()
  if (ui.viewOnly) ui.toggleViewOnly()
  await startANewSystem()
  useWalkthrough.getState().end()
}
