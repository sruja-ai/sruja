import { focusReview } from './reviewFocus.ts'
import { useT } from '../i18n/useT.ts'
import { compactReviewWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { startWalkthrough } from './walkthroughOffer.ts'
import { counted } from '../model/notes.ts'
import { openExample, type Sample } from '../state/examples.ts'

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
    if (keyboard) requestAnimationFrame(() => document.getElementById('review-trigger')?.focus())
    return
  }
  useUi.getState().showReview()
  if (keyboard) focusReview()
}

/** Sample content is opt-in. The bundled drawings also work offline. */
export function SampleList({ samples, close }: { samples: readonly Sample[]; close: () => void }) {
  const t = useT()
  const idle = useWalkthrough(state => state.at === null && !state.sampleRefused)
  const takeTour = () => {
    close()
    void startWalkthrough()
  }
  return (
    <details className="library__section library__examples">
      <summary className="help__heading">{t('library.examples')}</summary>
      <a className="link-button" href="https://sruja.ai/examples/" target="_blank" rel="noopener noreferrer">{t('library.guidedExamples')} ↗</a>
      {idle && <button className="button" type="button" onClick={takeTour}>{t('walkthrough.take')}</button>}
      <ul className="samples">
        {samples.map((sample) => {
          const scenarios = sample.model.flows?.length ?? 0
          const { blocks, notes } = counted(sample.model.nodes)
          return (
            <li key={`${sample.packId}:${sample.id}`} className="sample">
              <button type="button" className="sample__open" onClick={event => {
                close()
                if (sample === samples[0]) void reviewOrders(sample, event.detail === 0)
                else void openExample(sample)
              }}>
                <span className="sample__name">{sample.name}</span>
                <span className="sample__detail">
                  {blocks} {blocks === 1 ? 'block' : 'blocks'}
                  {notes > 0 && ` · ${notes} ${notes === 1 ? 'note' : 'notes'}`}
                  {scenarios > 0 && ` · ${scenarios} ${scenarios === 1 ? 'scenario' : 'scenarios'}`} · from {sample.packName}
                </span>
                {sample.description && <span className="sample__description">{sample.description}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
