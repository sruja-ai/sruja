import { useEffect } from 'react'
import { useDiagramCounts } from '../state/systemReview.ts'
import { lenses } from '../io/navLink.ts'
import { currentLens, visitLens } from '../state/lensNavigation.ts'
import { useDiagrams, rememberCurrentVisit } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

export function AllSystemsLink() {
  return <button type="button" className="all-systems-link" onClick={() => useUi.setState({ allSystems: true, library: true })}>All systems</button>
}

export function LensSwitch() {
  const reviewing = useUi(state => state.reviewMarks)
  const overview = useUi(state => state.overview)
  const counts = useDiagramCounts()
  const active = useUi(currentLens)
  const id = useDiagrams(state => state.id)
  useEffect(() => {
    // Direct actions like selecting a block or opening a badge can change the visible lens.
    if (id && history.state?.id === id && history.state.lens && history.state.lens !== active && active) rememberCurrentVisit()
  }, [active, id])
  if (overview) return null
  const toggleQuestions = () => {
    if (!reviewing) return visitLens('questions')
    useUi.getState().hideReview()
    rememberCurrentVisit()
  }

  return (
    <div className="lens-switch" role="group" aria-label="Navigation">
      <AllSystemsLink />
      {lenses.map(lens => lens === 'questions' ? (
        <button type="button" key={lens} aria-description={counts.questions + ' open'} aria-pressed={reviewing} onClick={toggleQuestions}>
          Questions <span className="lens-switch__count" aria-hidden="true">{counts.questions}</span>
        </button>
      ) : (
        <button type="button" key={lens} aria-pressed={active === lens} onClick={() => visitLens(lens)}>
          {lens === 'about' ? 'About' : 'Changes'}
        </button>
      ))}
    </div>
  )
}
