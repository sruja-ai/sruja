import { controlFields } from '../rules/policyControl.ts'
import type { CheckControl } from '../rules/policyControl.ts'
import './policy-control.css'

/** The day as the browser's own calendar has it, written YYYY-MM-DD, so it compares with a date read from a file. */
function today(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * Where a policy question comes from, whom it belongs to and what would answer it: closed until it is asked for,
 * and drawn the same on a card of the review and in the policy sheet. It says where a question comes from and
 * nothing more: a source stays text, nothing here is a link, and nothing is fetched. A review date gone by is
 * said as due, by the day the browser has.
 */
export function PolicyControl({ control }: { control: CheckControl }) {
  return (
    <details className="policy-control">
      <summary>Where this comes from</summary>
      <dl className="policy-control__fields">
        {controlFields.flatMap(([field, label]) => {
          const written = control[field]
          if (written === undefined) return []
          return (
            <div className="policy-control__row" key={field}>
              <dt>{label}</dt>
              <dd>{field === 'reviewBy' && written < today() ? `Was due for review on ${written}` : written}</dd>
            </div>
          )
        })}
      </dl>
    </details>
  )
}
