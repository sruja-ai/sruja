import { Play, X } from 'lucide-react'
import { LEVEL_LABEL } from '../model/levels.ts'
import { putTourAway, stepTour, tourHere } from '../state/tour.ts'
import { useUi } from '../state/ui.ts'

/**
 * The bar that offers a newcomer the tour (spec 19, N.2b): it steps through the map's tree, top to
 * bottom, one diagram at a time, with each diagram's name and level as the caption. The bar is put
 * away for good with its ×. The tour itself is offered when a system is opened from a link for the
 * first time; this draws the bar and its caption.
 */
export function TourBar() {
  const tour = useUi((state) => state.tour)
  if (!tour) return null
  const step = tour.steps[tour.at]
  if (!step) return null
  const last = tour.at >= tour.steps.length - 1

  return (
    <aside className="tour-bar" aria-label="Tour of this system">
      <button type="button" className="tour-bar__play" onClick={() => void (tour.at === 0 ? tourHere() : stepTour())}>
        <Play size={14} aria-hidden="true" />
        {tour.at === 0 ? 'Take the tour' : last ? 'Last one' : 'Next'}
      </button>
      <p className="tour-bar__caption">
        <span className="tour-bar__name">{step.name}</span>
        {step.caption.includes('·') && <span className="tour-bar__level">{step.caption.split('·')[1]?.trim()}</span>}
        <span className="tour-bar__count">
          {tour.at + 1} of {tour.steps.length}
        </span>
      </p>
      <button type="button" className="tour-bar__close" aria-label="Put the tour away" onClick={putTourAway}>
        <X size={14} aria-hidden="true" />
      </button>
    </aside>
  )
}

/** The C4 label of a tour step, when it has one. */
export function levelLabelOf(caption: string): string | undefined {
  const said = caption.split('·')[1]?.trim()
  return said && Object.values(LEVEL_LABEL).includes(said as (typeof LEVEL_LABEL)[keyof typeof LEVEL_LABEL]) ? said : undefined
}
