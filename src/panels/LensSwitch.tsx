import { useEffect } from 'react'
import { lenses } from '../io/navLink.ts'
import { currentLens, visitLens } from '../state/lensNavigation.ts'
import { useDiagrams, rememberCurrentVisit } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

export function LensSwitch() {
  const active = useUi(currentLens)
  const id = useDiagrams(state => state.id)
  useEffect(() => {
    // Direct actions like selecting a block or opening a badge can change the visible lens.
    if (id && history.state?.id === id && history.state.lens && history.state.lens !== active && active) rememberCurrentVisit()
  }, [active, id])
  return (
    <div className="lens-switch" role="group" aria-label="Navigation">
      <button type="button" className="all-systems-link" onClick={() => useUi.setState({ allSystems: true, library: true })}>All systems</button>
      {lenses.map(lens => (
        <button type="button" key={lens} aria-pressed={active === lens} onClick={() => visitLens(lens)}>
          {lens === 'about' ? 'About' : lens === 'questions' ? 'Questions' : 'Changes'}
        </button>
      ))}
    </div>
  )
}
