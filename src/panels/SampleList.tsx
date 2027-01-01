import { Suspense, useState } from 'react'
import { markOverviewLanding } from '../state/overviewNavigation.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { challengeSample } from '../challenges/open.ts'
import { ChallengeList } from './ChallengeList.tsx'
import { SampleButton } from './SampleButton.tsx'
import { lazyPart } from './lazyPart.ts'
import { focusReview } from './reviewFocus.ts'
import { useT } from '../i18n/useT.ts'
import { compactReviewWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { startWalkthrough } from './walkthroughOffer.ts'
import { counted } from '../model/notes.ts'
import { openExample, ordersExample, type Sample } from '../state/examples.ts'

async function reviewOrders(orders: Sample, keyboard: boolean) {
  // The review covers the canvas on a phone, so the diagram is shown first and the status line leads to its questions.
  const compact = compactReviewWindow()
  const { reviewMarks } = useUi.getState()
  // Set before the example opens, so its first fit already leaves room for the review.
  if (!compact) useUi.setState({ reviewMarks: true })
  const opened = await openExample(orders)
  if (opened === 'refused') {
    useUi.setState({ reviewMarks })
    return
  }
  if (compact) {
    // A first visit to Overview needs a download. Keep the local drawing visible when offline.
    if (navigator.onLine === false) markOverviewLanding(useDiagrams.getState().id)
    if (keyboard) requestAnimationFrame(() => document.getElementById('review-trigger')?.focus())
    return
  }
  useUi.getState().showReview()
  if (keyboard) focusReview()
}

const PackSamples = lazyPart(() => import('./PackSamples.tsx').then(part => ({ default: part.PackSamples })))

/** Orders and the walkthrough work offline, even before the optional catalog has loaded. */
export function SampleList({ close }: { close: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const t = useT()
  const idle = useWalkthrough(state => state.at === null && !state.sampleRefused)
  const takeTour = () => {
    close()
    void startWalkthrough()
  }
  return (
    <details className="library__section library__examples" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="help__heading">{t('library.examples')}</summary>
      <a className="link-button" href="https://sruja.ai/examples/" target="_blank" rel="noopener noreferrer">{t('library.guidedExamples')} ↗</a>
      {idle && <button className="button" type="button" onClick={takeTour}>{t('walkthrough.take')}</button>}
      {expanded && <Samples close={close} />}
    </details>
  )
}

function Samples({ close }: { close: () => void }) {
  const [orders] = useState(ordersExample)
  const cleared = useUi(state => state.cleared)
  return (
    <>
      <details className="dialog__details">
        <summary>Challenges</summary>
        <p className="dialog__text">Fix a small system until every goal is met, then read why it matters.</p>
        <ChallengeList cleared={cleared} onOpen={challenge => {
          close()
          void openExample(challengeSample(challenge)).then(opened => {
            if (opened === 'refused') return
            // The user chose a challenge, so keep its goals visible even on a phone.
            markOverviewLanding(useDiagrams.getState().id)
            const ui = useUi.getState()
            if (ui.overview) ui.setOverview(false)
            if (!ui.panelOpen) ui.togglePanel()
          })
        }} />
      </details>
      <ul className="samples">
        <SampleButton
          sample={{ ...orders, ...counted(orders.model.nodes), scenarios: orders.model.flows?.length ?? 0 }}
          onOpen={keyboard => {
            close()
            void reviewOrders(orders, keyboard)
          }}
        />
        <Suspense fallback={<li role="status">Loading examples…</li>}>
          <PackSamples close={close} renderUnavailable={notice => <li>{notice}</li>} />
        </Suspense>
      </ul>
    </>
  )
}
