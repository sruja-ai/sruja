import { X } from 'lucide-react'
import { IconButton } from './IconButton.tsx'
import { putTheTipsAway, startBlank, tipsFor } from './tips.ts'
import { useUi } from '../state/ui.ts'

/**
 * The tips for getting started, on a first visit. A bar above the panels and the canvas, with the way to a blank canvas
 * and the way to put it away, which is remembered. There is no tour: the example is on show at once, with its review,
 * and the tips only say where to start.
 */
export function Tips() {
  // The tips say the way that works now, so the way to a block follows the blocks panel, and the
  // drawing being only looked at.
  const tips = tipsFor(useUi((state) => state.paletteOpen), useUi((state) => state.viewOnly))
  return (
    <section className="tips" aria-label="Tips for getting started">
      <ul className="tips__list">
        {tips.map(([name, said]) => (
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
