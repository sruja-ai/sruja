import { Suspense, useState } from 'react'
import { lazyPart } from './lazyPart.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'

const MaturityDialog = lazyPart(() => import('./MaturityDialog.tsx').then(part => ({ default: part.MaturityDialog })))
const CodeCheckDialog = lazyPart(() => import('./CodeCheckDialog.tsx').then(part => ({ default: part.CodeCheckDialog })))

export function ChangesPanel() {
  const [assessing, setAssessing] = useState(false)
  const [checking, setChecking] = useState(false)
  const id = useDiagrams(state => state.id)
  const name = useDiagrams(state => state.name)
  const canReview = import.meta.env.VITE_VERSION_REVIEW === '1' && teamOriginOf(id) !== null
  return (
    <section className="changes-panel" aria-label="Changes">
      <h3>Changes to {name}</h3>
      <button type="button" onClick={() => useUi.getState().setComparing(true, 'target')}>
        Current vs target
        <span>Plan additions, removals and changes. Compare review questions without applying edits.</span>
      </button>
      <button type="button" onClick={() => useUi.getState().setComparing(true, 'proposal')}>
        Proposed change
        <span>Review a handoff, another design or a deployed file. Apply selected changes locally.</span>
      </button>
      <button type="button" onClick={() => useUi.getState().setTimeline(true)}>
        Version history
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
      <button type="button" aria-haspopup="dialog" onClick={() => setChecking(true)}>
        Check against code
        <span>Ask your coding agent to compare blocks and connections with source files.</span>
      </button>
      <button type="button" aria-haspopup="dialog" onClick={() => setAssessing(true)}>
        Architecture maturity
        <span>See evidence, gaps and next steps for this diagram.</span>
      </button>
      {assessing && <Suspense fallback="Opening assessment…"><MaturityDialog close={() => setAssessing(false)} /></Suspense>}
      {checking && <Suspense fallback="Opening code check…"><CodeCheckDialog close={() => setChecking(false)} /></Suspense>}
      {canReview && <button type="button" onClick={() => useUi.getState().setVersionReview(true)}>
        Version review
        <span>Check who approved the published version.</span>
      </button>}
    </section>
  )
}
