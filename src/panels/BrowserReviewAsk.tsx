import { Suspense, useSyncExternalStore } from 'react'
import { browserReviewActive, stopBrowserReview, browserReviewAsked, subscribeBrowserReview, withdrawBrowserReviewAsk } from './browserReview.ts'
import { Dialog } from './Dialog.tsx'
import { lazyPart } from './lazyPart.ts'

const AskSheet = lazyPart(() => import('./BrowserReview.tsx').then(part => ({ default: part.BrowserReviewAskSheet })))

/** The ask before browser agents may read the diagram, over the page only while it is open. Its code comes with the row that asks. */
export function BrowserReviewAsk() {
  const asked = useSyncExternalStore(subscribeBrowserReview, browserReviewAsked, () => false)
  if (!asked) return null
  return (
    <Suspense fallback={null}>
      <AskSheet renderUnavailable={(notice) => <Dialog title="Allow browser agent review?" onClose={withdrawBrowserReviewAsk}>{notice}</Dialog>} />
    </Suspense>
  )
}

export function BrowserReviewStatus() {
  const active = useSyncExternalStore(subscribeBrowserReview, browserReviewActive, () => false)
  if (!active) return null
  return (
    <button type="button" className="button agent-access" onClick={stopBrowserReview}>
      Agent can read this · Stop
    </button>
  )
}
