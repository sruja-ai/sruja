import { markOverviewLanding } from '../state/overviewNavigation.ts'
import { core } from '../packs/core/manifest.ts'
import { examplesFor, openExample } from '../state/examples.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { viewOnlyChrome } from '../state/editingLock.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { putTheTipsAway, startANewSystem } from './tips.ts'

/*
 * What starts the walkthrough of a first review, and what ends it (panels/walkthrough.ts says what each step is about, and
 * WalkthroughBar.tsx draws it). The offer itself is said in the language of the screen: `walkthrough.offer` and
 * `walkthrough.refused` in the catalog (i18n/), never as words written here.
 */

/** Leads the focus to the bar's next action, so the keys go on from there once the sheet that started it has closed. */
function focusWalkthroughAction(): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('.walkthrough__action')?.focus())
}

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
    // The bar now says so, and the keys go on from its own button: when requested from the Library,
    // the button that was pressed is gone by now.
    focusWalkthroughAction()
    return
  }
  // A requested walkthrough needs the drawing even when a phone would normally open its overview.
  markOverviewLanding(useDiagrams.getState().id)
  useUi.getState().showReview()
  useWalkthrough.getState().start(useDiagrams.getState().id)
  // The step's own part leads the focus to its action once it has loaded (WalkthroughStep.tsx).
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
  if (viewOnlyChrome(ui)) ui.toggleViewOnly()
  await startANewSystem()
  useWalkthrough.getState().end()
}
