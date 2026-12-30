import { decisionLine, type DecisionChange } from '../io/decisionHistory.ts'
import { safeHref } from '../model/about.ts'

export function DecisionChanges({ changes }: { changes: readonly DecisionChange[] }) {
  return (
    <section className="compare__group" aria-label="Decision history">
      <h4 className="compare__group-title">Decision history</h4>
      <ul className="compare__list">
        {changes.map(change => {
          const { decision, previous, changed } = change
          const href = safeHref(decision.link)
          return (
            <li key={`${change.kind}:${decision.id}`} className="compare__difference">
              <strong>{decisionLine(change)}</strong>
              <div>{decision.statement}</div>
              {decision.date && <div>{decision.date}</div>}
              {decision.context && <div>Reason · {decision.context}</div>}
              {decision.tradeoffs && <div>Trade-offs · {decision.tradeoffs}</div>}
              {href && <a href={href} target="_blank" rel="noopener noreferrer">Read ADR</a>}
              {previous && changed.length > 0 && (
                <details>
                  <summary>Previous values</summary>
                  {changed.map(key => <div key={key}>{key} · {previous[key] ?? 'Not recorded'}</div>)}
                </details>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
