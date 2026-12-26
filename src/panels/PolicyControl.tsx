import { calendarToday } from '../model/today.ts'
import { controlFields } from '../rules/policyControl.ts'
import type { CheckControl } from '../rules/policyControl.ts'
import './policy-control.css'

/**
 * Where a policy question comes from, whom it belongs to and what would answer it: closed until it is asked for,
 * and drawn the same on a card of the review and in the policy sheet. It says where a question comes from and
 * nothing more: a source stays text, nothing here is a link, and nothing is fetched. A review date gone by is
 * said as due, by the day the browser has.
 */
export function PolicyControl({ control, expanded }: { control: CheckControl; expanded?: boolean }) {
  return (
    <details className="policy-control" open={expanded}>
      <summary>Where this comes from</summary>
      <dl className="policy-control__fields">
        {controlFields.flatMap(([field, label]) => {
          const written = control[field]
          if (written === undefined) return []
          return (
            <div className="policy-control__row" key={field}>
              <dt>{label}</dt>
              <dd>{field === 'reviewBy' && written < calendarToday() ? `Was due for review on ${written}` : written}</dd>
            </div>
          )
        })}
      </dl>
    </details>
  )
}
