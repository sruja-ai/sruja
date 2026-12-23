import { useRef } from 'react'
import { plural } from '../model/summary.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { useDiagram } from '../state/store.ts'

const NONE: readonly Policy[] = []

/** The policies whose questions are part of the review of the open diagram. */
export function AppliedPolicies() {
  const policies = useDiagram((state) => state.model.policies ?? NONE)
  const heading = useRef<HTMLHeadingElement>(null)

  const remove = (id: string) => {
    useDiagram.getState().removePolicy(id)
    // The button goes with its row, so the focus moves to what the row was under.
    heading.current?.focus()
  }

  return (
    <section className="policy__applied" aria-labelledby="policy-applied-title">
      <h3 id="policy-applied-title" ref={heading} tabIndex={-1} className="policy__heading">In this diagram’s review</h3>
      {policies.length === 0 && <p className="policy__about">No policy yet. Check the diagram against one below, then add it.</p>}
      {policies.length > 0 && (
        <ul className="policy__list">
          {policies.map((policy) => (
            <li key={policy.id} className="policy__pick policy__row">
              <span className="policy__name">{policy.name}</span>
              <span className="policy__meta">
                {plural(policy.rules.length, 'check')}
                {policy.turnsOff && policy.turnsOff.length > 0 && ` · turns off ${plural(policy.turnsOff.length, 'question')}`} · v{policy.version}
              </span>
              <button type="button" className="link-button" aria-label={`Remove ${policy.name} from the review`} onClick={() => remove(policy.id)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
