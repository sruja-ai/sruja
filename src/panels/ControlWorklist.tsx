import { useState } from 'react'
import { controlWorklist, type ControlIssue } from '../io/controlWorklist.ts'
import type { PortfolioRow } from '../io/portfolio.ts'

export type ControlListProps = {
  rows: PortfolioRow[]
  opening: boolean
  open: (row: PortfolioRow, diagram: string, check: string) => Promise<void>
}

export function ControlWorklist({ rows, opening, open }: ControlListProps) {
  const [owner, setOwner] = useState<string | null>(null)
  const [issue, setIssue] = useState<ControlIssue>('all')
  const [limit, setLimit] = useState(20)
  const { owners, items, total } = controlWorklist(rows, owner, issue)
  const excluded = owner && !owners.includes(owner)
  return <details className="control-worklist">
    <summary>Policy controls by owner · {items.length} of {total}</summary>
    <p className="share__note">Each check counts once per diagram, even if it raised no question. An evidence request describes what to collect. It does not verify evidence.</p>
    <div className="portfolio__fields">
      <label className="field">Control owner
        <select className="text-input" name="control-owner" value={owner === null ? 'all' : 'owner:' + owner} onChange={event => {
          const value = event.target.value
          setOwner(value === 'all' ? null : value.slice(6))
          setLimit(20)
        }}>
          <option value="all">All control owners</option>
          <option value="owner:">Unassigned</option>
          {excluded && <option value={'owner:' + owner}>{owner} (outside selection)</option>}
          {owners.map(name => <option key={name} value={'owner:' + name}>{name}</option>)}
        </select>
      </label>
      <label className="field">Control status
        <select className="text-input" name="control-status" value={issue} onChange={event => {
          setIssue(event.target.value as ControlIssue)
          setLimit(20)
        }}>
          <option value="all">All checks</option>
          <option value="overdue">Review overdue</option>
          <option value="date">Review date missing</option>
          <option value="evidence">Evidence request missing</option>
        </select>
      </label>
    </div>
    <p role="status">{items.length ? `${items.length} matching ${items.length === 1 ? 'control' : 'controls'}` : 'No matching controls in the available diagrams.'}</p>
    {items.slice(0, limit).map(({ row, drawing, control }) =>
      <div className="portfolio__workload" key={JSON.stringify([row.system.id, drawing.id, control.check])}>
        <div>
          <strong>{control.owner || 'Unassigned'} · {control.check}</strong>
          <p>{row.system.name} · {drawing.name}</p>
          <p>{control.overdue ? 'Overdue since ' : control.reviewBy ? 'Review by ' : 'Review date missing'}{control.reviewBy}
            {!control.evidenceRequested && ' · Evidence request missing'}</p>
        </div>
        <button type="button" className="button" disabled={opening}
          aria-label={`Review control ${control.check} in ${row.system.name} · ${drawing.name}`}
          onClick={() => void open(row, drawing.id, control.check)}>Review control</button>
      </div>)}
    {limit < items.length && <button className="button" type="button" onClick={() => setLimit(limit + 20)}>Show more controls ({items.length - limit} left)</button>}
  </details>
}
