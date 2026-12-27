import type { webReview } from '../io/webReview.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

type BrowserTools = { registerTool: (tool: ReturnType<typeof webReview>[number], options: { signal: AbortSignal }) => Promise<void> }

/** What an ask or a grant is for: the diagram that was open and the editor snapshot it held when it was asked. */
type Snapshot = { model: Model; diagramId: string }

export type BrowserReviewAllowed = 'allowed' | 'changed' | 'unavailable'

const listeners = new Set<() => void>()
const notify = () => {
  for (const tell of listeners) tell()
}

let asked: Snapshot | null = null
let revision: { model: Model; value: string } | undefined
export const browserRevision = () => active ? revision : undefined
let active: AbortController | null = null
let stopUnloadWatch: (() => void) | null = null

/** The same diagram, untouched, still on screen. Anything else is a different diagram, whatever it is called. */
const onScreen = (snapshot: Snapshot) => useDiagrams.getState().id === snapshot.diagramId && useDiagram.getState().model === snapshot.model

export const subscribeBrowserReview = (tell: () => void) => {
  listeners.add(tell)
  return () => {
    listeners.delete(tell)
  }
}
export const browserReviewActive = () => active !== null
export const browserReviewAsked = () => asked !== null

/** Closes the ask, and returns what it was for, or null when nothing was asked. */
function settleAsk(): Snapshot | null {
  stopUnloadWatch?.()
  stopUnloadWatch = null
  const snapshot = asked
  asked = null
  if (snapshot) notify()
  return snapshot
}

/**
 * Asks whether browser agents may read the diagram on screen, as it is now. Nothing is shared until
 * `allowBrowserReview` says so. Does nothing while an ask is open or access is on.
 */
export function askBrowserReview(): void {
  if (asked || active) return
  asked = { model: useDiagram.getState().model, diagramId: useDiagrams.getState().id }
  // As more.ts does for a sheet: the row is gone once its ask is open, and the ask gives the focus back to what had it.
  if (typeof document !== 'undefined') document.querySelector<HTMLButtonElement>('button[aria-label="More"]')?.focus()
  useUi.getState().setMorePage(null)
  if (typeof window !== 'undefined') {
    // A page kept in the back-forward cache comes back as it was, ask and all. Its unload ended the ask.
    const onUnload = () => {
      settleAsk()
    }
    window.addEventListener('pagehide', onUnload, { once: true })
    stopUnloadWatch = () => window.removeEventListener('pagehide', onUnload)
  }
  notify()
}

/** Closes the ask without sharing anything: for Cancel, Escape and the Close button. */
export function withdrawBrowserReviewAsk(): void {
  settleAsk()
}

/**
 * Shares the diagram the ask was for, and only that: the same diagram, untouched, still on screen.
 * Returns null when nothing was asked (the ask was cancelled or the page unloaded), and `changed`
 * when the diagram was edited or changed meanwhile, so that nothing is shared either way.
 */
export async function allowBrowserReview(): Promise<BrowserReviewAllowed | null> {
  const snapshot = settleAsk()
  if (!snapshot) return null
  if (!onScreen(snapshot)) return 'changed'
  const api = (document as Document & { modelContext?: BrowserTools }).modelContext
  if (!api) return 'unavailable'
  return startBrowserReview(api, snapshot)
}

/** Ends the access now. A tool the browser still holds answers that its review is stale. */
export function stopBrowserReview(): void {
  active?.abort()
}

function change(next: AbortController | null) {
  active = next
  notify()
}

/** Registers the read-only tools for one snapshot. They go when it is edited, left, unloaded or stopped. */
async function startBrowserReview(api: BrowserTools, snapshot: Snapshot): Promise<BrowserReviewAllowed | null> {
  const controller = new AbortController()
  const { signal } = controller
  const current = () => !signal.aborted && onScreen(snapshot)
  const expire = () => {
    if (!current()) controller.abort()
  }
  const offModel = useDiagram.subscribe(expire)
  const offDiagram = useDiagrams.subscribe(expire)
  window.addEventListener('pagehide', () => controller.abort(), { signal })
  signal.addEventListener('abort', () => {
    offModel()
    offDiagram()
    revision = undefined
    change(null)
  }, { once: true })
  const value = crypto.randomUUID()
  change(controller)
  try {
    // Fetched here, so the page does not carry the tools until someone allows them.
    const { webReview } = await import('../io/webReview.ts')
    if (signal.aborted) return null
    await Promise.all(webReview(snapshot.model, current, value).map(tool => api.registerTool(tool, { signal })))
    if (!current()) return null
    revision = { model: snapshot.model, value }
    return 'allowed'
  } catch {
    if (signal.aborted) return null
    controller.abort()
    return 'unavailable'
  }
}
