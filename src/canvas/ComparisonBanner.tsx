import { useEffect, useState } from 'react'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { ShownComparison } from '../state/uiCanvas.ts'
import type { ComparisonMarks } from './comparisonMarks.ts'
import { useBannerPosition } from './useBannerPosition.ts'

/** Names the design being compared, says what the marks mean, and offers the ways out. Draws nothing while `marks` is null. */
export function ComparisonBanner({ shown, marks }: { shown: ShownComparison; marks: ComparisonMarks | null }) {
  const [expanded, setExpanded] = useState(false)
  const activePlan = useDiagram(state => shown.plan?.base === state.model)
  const { banner, attach, position } = useBannerPosition()
  // The sheet that asked for the marks has closed, so the focus moves here: the banner is read out and its buttons are one Tab away.
  useEffect(() => {
    banner.current?.focus({ preventScroll: true })
    return () => {
      // A button of the banner had the focus when the comparison ended. The canvas takes it, so the keyboard keeps its place.
      if (document.activeElement === null || document.activeElement === document.body) {
        document.querySelector<HTMLElement>('main.app__canvas')?.focus({ preventScroll: true })
      }
    }
  }, [banner, shown])

  if (!marks) return null
  const { onlyHere, changed, onlyThere } = marks.counts
  return position(
    <div className="canvas-banner comparison-banner" role="group" aria-label={`Comparison with ${shown.otherName}`} tabIndex={-1} ref={attach}>
      <span className="canvas-banner__text comparison-banner__text">
        {shown.openRole ? (shown.openRole === 'current' ? 'Current diagram · Target ' : 'Target diagram · Current ') : 'Compared with '}<strong>{shown.otherName}</strong>
        {onlyHere > 0 && <span className="comparison-key is-only-here">{onlyHere} only here</span>}
        {changed > 0 && <span className="comparison-key is-changed">{changed} set differently</span>}
        {onlyThere > 0 && <span>{onlyThere} only there, not drawn here</span>}
        {onlyHere + changed + onlyThere === 0 && <span>No differences left</span>}
      </span>
      {activePlan && shown.plan && (
        <details className="comparison-status" open={expanded}>
          <summary onClick={event => {
            event.preventDefault()
            setExpanded(open => !open)
          }}>Implementation status ({shown.plan.labels.length})</summary>
          <ul>{shown.plan.labels.map(label => <li key={label.key}>{label.item} · <strong>{label.status}</strong></li>)}</ul>
        </details>
      )}
      <span className="comparison-banner__actions">
        <button type="button" className="button" onClick={() => useUi.getState().setComparing(true, shown.openRole ? 'target' : 'diagrams')}>
          Back to comparison
        </button>
        <button type="button" className="button button--primary" onClick={() => useUi.getState().setComparisonShown(null)}>
          Stop
        </button>
      </span>
    </div>
  )
}
