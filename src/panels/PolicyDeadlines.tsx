import { useState } from 'react'
import type { PortfolioRow } from '../io/portfolio.ts'
import { policyDeadlines } from '../io/policyDeadlines.ts'

type Props = { rows: PortfolioRow[]; at: number; opening: boolean; open: (row: PortfolioRow, diagram: string) => Promise<void> }

export function PolicyDeadlines({ rows, at, opening, open }: Props) {
  const [days, setDays] = useState(30)
  const [limit, setLimit] = useState(20)
  const { today, through, items } = policyDeadlines(rows, at, days)
  const total = (overdue: boolean) => items.reduce((sum, item) => sum + (item.overdue === overdue ? item.count || 1 : 0), 0)
  return <details>
    <summary>Policy deadlines · {total(true)} past due · {total(false)} due through {through}</summary>
    <label className="field">Show past deadlines and
      <select name="portfolio-horizon" className="text-input" value={days} onChange={event => { setDays(Number(event.target.value)); setLimit(20) }}>
        {[7, 30, 90].map(n => <option key={n} value={n}>Today and the next {n} days</option>)}
      </select>
    </label>
    <p className="share__note">Dates as of {today}. Exceptions hold through the date shown. Open the design to review each affected target.</p>
    {!items.length && <p>No recorded deadlines in this window.</p>}
    {items.slice(0, limit).map(({ row, drawing, owner, check, due, count, overdue }, i) =>
      <div className="portfolio__workload" key={i}>
        <div><strong>{due} · {count ? count + (count === 1 ? ' exception' : ' exceptions') : 'Control review'}</strong>
          {overdue ? (count ? ' · Expired' : ' · Overdue') : due === today && ' · Today'}
          <div>{row.system.name} · {drawing.name} · {check} · {owner || 'No control owner'}</div>
        </div>
        <button type="button" className="button" disabled={opening} onClick={() => void open(row, drawing.id)}>Open {row.system.name}</button>
      </div>)}
    {items.length > limit && <button type="button" className="button" onClick={() => setLimit(limit + 20)}>Show more deadlines ({items.length - limit} left)</button>}
  </details>
}
