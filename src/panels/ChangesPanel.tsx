import { useDiagrams } from '../state/diagrams.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'

export function ChangesPanel() {
  const id = useDiagrams(state => state.id)
  const name = useDiagrams(state => state.name)
  const canReview = import.meta.env.VITE_VERSION_REVIEW === '1' && teamOriginOf(id) !== null
  return (
    <section className="changes-panel" aria-label="Changes">
      <h3>Changes to {name}</h3>
      <button type="button" onClick={() => useUi.getState().setComparing(true, 'proposal')}>
        Proposed change
        <span>Review a handoff, another design or a deployed file. Apply selected changes locally.</span>
      </button>
      <button type="button" onClick={() => useUi.getState().setTimeline(true)}>
        Architecture timeline
        <span>See saved revisions and what changed between them.</span>
      </button>
      <button type="button" onClick={() => useUi.getState().setComparing(true, 'diagrams')}>
        Compare designs
        <span>Find which questions a proposed design adds or settles.</span>
      </button>
      <button type="button" onClick={() => useUi.getState().setComparing(true, 'deployed')}>
        Compare with what is deployed
        <span>Check a Compose, Kubernetes or Terraform file against this diagram.</span>
      </button>
      {canReview && <button type="button" onClick={() => useUi.getState().setVersionReview(true)}>
        Version review
        <span>Check who approved the published version.</span>
      </button>}
    </section>
  )
}
