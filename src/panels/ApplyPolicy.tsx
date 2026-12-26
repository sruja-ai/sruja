import { useRef } from 'react'
import { planPolicy } from '../model/appliedPolicies.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { useDiagram } from '../state/store.ts'

/** Adds a policy to the review of the open diagram, updates it or takes it out, after saying what that changes. */
export function ApplyPolicy({ policy }: { policy: Policy }) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const { applyPolicy, removePolicy } = useDiagram.getState()
  const { versionHere, lines, problem, upToDate } = planPolicy(model, policy, packs)

  const label = upToDate ? 'Remove from this diagram’s review' : versionHere === undefined ? 'Add to this diagram’s review' : `Update this diagram to v${policy.version}`
  const action = useRef<HTMLButtonElement>(null)
  const act = () => {
    action.current?.focus({ preventScroll: true })
    if (upToDate) removePolicy(policy.id)
    else applyPolicy(policy)
  }

  return (
    <div className="policy__apply">
      {/* A new policy is described by its results below. What an update changes, and what is no longer asked, is not. */}
      {!upToDate && (versionHere !== undefined || policy.turnsOff !== undefined) && (
        <ul className="policy__changes">
          {lines.filter((line) => versionHere !== undefined || !line.startsWith('New check: ')).map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      {problem && <p className="policy__said policy__said--wrong">{problem}</p>}
      {/* One button for all three, so it keeps the focus when what it does changes. */}
      <button ref={action} type="button" className="button" disabled={problem !== null} onClick={act}>{label}</button>
      <p className="policy__source" role="status">
        {upToDate ? 'Its questions are in the Review tab.' : 'An added policy is kept in the diagram, so it goes with its file and shared copies.'}
      </p>
    </div>
  )
}
