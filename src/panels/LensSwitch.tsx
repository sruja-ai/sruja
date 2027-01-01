import { useEffect } from 'react'
import { useDiagramCounts } from '../state/systemReview.ts'
import { lenses, type Lens } from '../io/navLink.ts'
import { currentLens, visitLens } from '../state/lensNavigation.ts'
import { useDiagrams, rememberCurrentVisit } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

export function AllSystemsLink() {
  return <button type="button" className="all-systems-link" onClick={() => useUi.setState({ allSystems: true, library: true })}>All systems</button>
}

// Existing links keep their original names, including about and questions.
const labels: Record<Lens, string> = { about: 'Diagram', questions: 'Review', flows: 'Flows', changes: 'Changes' }

export function LensSwitch() {
  const overview = useUi(state => state.overview)
  const counts = useDiagramCounts()
  const active = useUi(currentLens)
  const id = useDiagrams(state => state.id)
  useEffect(() => {
    // Direct actions like selecting a block or opening a badge can change the visible lens.
    if (id && history.state?.id === id && history.state.lens && history.state.lens !== active && active) rememberCurrentVisit()
  }, [active, id])
  if (overview) return null
  const choose = (lens: Lens) => {
    if (active === 'questions' && lens === active) {
      useUi.getState().hideReview()
      rememberCurrentVisit()
    } else if (active === lens && lens !== 'about') {
      useUi.getState().togglePanel()
      rememberCurrentVisit()
    } else {
      visitLens(lens)
    }
  }

  return (
    <div className="lens-switch" role="group" aria-label="Navigation">
      {lenses.map(lens => (
        <button
          type="button"
          key={lens}
          aria-description={lens === 'questions' ? `${counts.questions} open` : undefined}
          aria-pressed={(active ?? 'about') === lens}
          onClick={() => choose(lens)}
        >
          {labels[lens]}
          {lens === 'questions' && counts.questions > 0 && <span className="lens-switch__count" aria-hidden="true"> {counts.questions}</span>}
        </button>
      ))}
    </div>
  )
}
