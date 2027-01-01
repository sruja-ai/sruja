import { Suspense, useState, type ReactNode } from 'react'
import { lazyPart } from './lazyPart.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import './changesPanel.css'

const MaturityDialog = lazyPart(() => import('./MaturityDialog.tsx').then(part => ({ default: part.MaturityDialog })))
const CodeCheckDialog = lazyPart(() => import('./CodeCheckDialog.tsx').then(part => ({ default: part.CodeCheckDialog })))

export function DiagramActions({ maturity, target, onAssessed }: { maturity?: string; target?: string; onAssessed?: () => void }) {
  const [assessing, setAssessing] = useState(false)
  const [checking, setChecking] = useState(false)
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => useUi.getState().setComparing(true, 'target')}>
        Current vs target
        <span>{target ?? 'Plan changes and track progress.'}</span>
      </button>
      <button type="button" aria-haspopup="dialog" onClick={() => setChecking(true)}>
        Check against code
        <span>{maturity ? 'Compare with source files' : 'Compare with source files using your coding agent.'}</span>
      </button>
      <button type="button" aria-haspopup="dialog" onClick={() => setAssessing(true)}>
        Architecture maturity
        <span>{maturity ?? 'Review evidence, gaps and next steps.'}</span>
      </button>
      {assessing && <Suspense fallback="Opening assessment…"><MaturityDialog close={() => { setAssessing(false); onAssessed?.() }} /></Suspense>}
      {checking && <Suspense fallback="Opening code check…"><CodeCheckDialog close={() => setChecking(false)} /></Suspense>}
    </>
  )
}

function ActionGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="changes-group" role="group" aria-label={title}>
      <h4>{title}</h4>
      {children}
    </div>
  )
}

export function ChangesPanel() {
  const id = useDiagrams(state => state.id)
  const name = useDiagrams(state => state.name)
  const canReview = import.meta.env.VITE_VERSION_REVIEW === '1' && teamOriginOf(id) !== null
  return (
    <section className="changes-panel" aria-label="Changes">
      <h3>Changes to {name}</h3>
      <ActionGroup title="Plan and assess">
        <DiagramActions />
      </ActionGroup>
      <ActionGroup title="Compare and apply">
        <button type="button" onClick={() => useUi.getState().setComparing(true, 'proposal')}>
          Proposed change
          <span>Review a proposal and apply selected changes locally.</span>
        </button>
        <button type="button" onClick={() => useUi.getState().setComparing(true, 'diagrams')}>
          Compare designs
          <span>See which questions a design adds or settles.</span>
        </button>
        <button type="button" onClick={() => useUi.getState().setComparing(true, 'deployed')}>
          Compare with what is deployed
          <span>Check a Compose, Kubernetes or Terraform file.</span>
        </button>
      </ActionGroup>
      <ActionGroup title="History">
        <button type="button" onClick={() => useUi.getState().setTimeline(true)}>
          Version history
          <span>See what changed between saved revisions.</span>
        </button>
        {canReview && <button type="button" onClick={() => useUi.getState().setVersionReview(true)}>
          Version review
          <span>Check who approved the published version.</span>
        </button>}
      </ActionGroup>
    </section>
  )
}
