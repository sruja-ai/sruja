import { packRegistry } from '../packs/appRegistry.ts'
import { describeLeftOut } from '../packs/registry.ts'
import type { LeftOut, Registry } from '../packs/registry.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * Loading the bundled packs again after their file could not be fetched. The diagram is left as it is: only what is
 * drawn and asked from it is worked out again with the packs there.
 */

const PACKS_STILL_MISSING_MSG =
  'The packs still could not be loaded. Check the connection, then try again. If this goes on, reload the page.'

/** One function for every message that offers the retry, so that all of them can be taken away once it works. */
const tryPacksAgain = () => void retryPacks()

const offerRetry = { stays: true, action: { label: 'Try again', run: tryPacksAgain } }

/** Says that a pack of the diagram is not running and why, with a way to try again where its file was not fetched. */
export function tellPackLeftOut(leftOut: LeftOut): void {
  useUi.getState().toast('info', describeLeftOut(leftOut), leftOut.canRetry ? offerRetry : undefined)
}

/** Fetches the packs that did not arrive. Returns whether every pack is here now, and says how it went. */
export async function retryPacks(registry: Registry = packRegistry): Promise<boolean> {
  const isLoaded = await registry.retry()
  const ui = useUi.getState()
  if (!isLoaded) {
    ui.toast('error', PACKS_STILL_MISSING_MSG, offerRetry)
    return false
  }
  for (const toast of ui.toasts) if (toast.action?.run === tryPacksAgain) ui.dismissToast(toast.id)
  useDiagram.getState().assume(useDiagram.getState().model)
  ui.toast('success', 'The packs are loaded.')
  return true
}
