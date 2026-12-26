import { useSyncExternalStore } from 'react'
import { useUi } from '../state/ui.ts'
import { allowBrowserReview, askBrowserReview, browserReviewActive, stopBrowserReview, subscribeBrowserReview, withdrawBrowserReviewAsk } from './browserReview.ts'
import { Dialog } from './Dialog.tsx'

/** The row in More that asks before browser agents may read the diagram, and stops them once they may. */
export function BrowserReview() {
  const enabled = useSyncExternalStore(subscribeBrowserReview, browserReviewActive, () => false)
  return (
    <li>
      <button className="more__row" type="button" onClick={() => (enabled ? stopBrowserReview() : askBrowserReview())}>
        <span className="more__text">
          <span className="menu__label">{enabled ? 'Stop browser agent review' : 'Allow browser agent review…'}</span>
          <span className="menu__hint">WebMCP · Read and preview only for this diagram</span>
        </span>
      </button>
    </li>
  )
}

/**
 * The ask before browser agents may read the diagram. Nothing is shared until Allow is chosen; Cancel, Escape and the
 * Close button share nothing. The tools' code is fetched only after that, so a page that never allows never carries it.
 */
export function BrowserReviewAskSheet() {
  const allow = async () => {
    const result = await allowBrowserReview()
    if (result === 'changed') useUi.getState().toast('error', 'The diagram changed before access was allowed, so nothing was shared. Open More and allow it again.')
    if (result === 'unavailable') useUi.getState().toast('error', 'Browser review tools could not start. Access is off.')
  }
  return (
    <Dialog title="Allow browser agent review?" onClose={withdrawBrowserReviewAsk}>
      <p className="dialog__text">Browser agents can read sensitive text in this diagram through WebMCP.</p>
      <ul className="dialog__text">
        <li>Read blocks, connections, IDs, names and labels.</li>
        <li>Read review questions, blockers and policy details, including owners and evidence requirements.</li>
        <li>Preview changes without applying or saving them.</li>
      </ul>
      <p className="dialog__text">
        Access ends when you edit, switch diagrams or reload. To stop sooner, open <strong>More</strong> and choose <strong>Stop browser agent review</strong>.
      </p>
      <div className="dialog__actions">
        <button type="button" className="button" data-first onClick={withdrawBrowserReviewAsk}>
          Cancel
        </button>
        <button type="button" className="button button--primary" onClick={() => void allow()}>
          Allow for this diagram
        </button>
      </div>
    </Dialog>
  )
}
