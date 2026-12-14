import { X } from 'lucide-react'
import { IconButton } from './IconButton.tsx'
import { TIPS, putTheTipsAway, startBlank } from './tips.ts'

/**
 * The tips for getting started, on a first visit. A bar above the panels and the canvas, with the way to a blank canvas
 * and the way to put it away, which is remembered. There is no tour: the example is on show at once, with its review,
 * and the tips only say where to start.
 */
export function Tips() {
  return (
    <section className="tips" aria-label="Tips for getting started">
      <ul className="tips__list">
        {TIPS.map(([name, said]) => (
          <li key={name} className="tips__item">
            <strong className="tips__name">{name}</strong> {said}
          </li>
        ))}
      </ul>
      <div className="tips__end">
        <button type="button" className="button" onClick={() => void startBlank()}>
          Start from a blank canvas
        </button>
        <IconButton label="Put the tips away" onClick={putTheTipsAway}>
          <X size={16} />
        </IconButton>
      </div>
    </section>
  )
}
