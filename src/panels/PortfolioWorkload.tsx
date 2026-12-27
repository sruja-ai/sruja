import { useState } from 'react'
import type { PortfolioSystem } from '../io/portfolio.ts'
import { taskWorkload } from '../io/taskWorkload.ts'

type Props = {
  systems: PortfolioSystem[]
  at: number
  selected: string
  choose: (owner: string) => void
}

export function PortfolioWorkload({ systems, at, selected, choose }: Props) {
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(25)
  const { owners, unavailable, unscanned } = taskWorkload(systems, at)
  const words = search.trim().toLowerCase()
  const matches = owners.filter(row => row.owner.toLowerCase().includes(words))
  const total = owners.reduce((sum, row) => sum + row.open, 0)
  const overdue = owners.reduce((sum, row) => sum + row.overdue, 0)
  return <>
    <details>
      <summary>Workload by owner · {total} open · {overdue} overdue</summary>
      <p className="share__note">Counts reflect the filters above. Choose an owner to narrow the task list. Owner labels may refer to people or teams.</p>
      {(unavailable > 0 || unscanned > 0) && <p className="share__note is-warning">
        Missing task data · {unavailable} unavailable · {unscanned} unscanned
      </p>}
      {(owners.length > 10 || search) && <label className="field">Find a task owner
        <input type="search" className="text-input" name="workload-owner" value={search}
          onChange={event => { setSearch(event.target.value); setLimit(25) }} />
      </label>}
      {!matches.length && <p className="share__note">No matching owners in the available tasks.</p>}
      {matches.slice(0, limit).map(row => (
        <div key={row.owner} className="portfolio__workload">
          <div>
            <strong>{row.owner}</strong>
            <p>{row.open} open · {row.overdue} overdue · {row.dueToday} due today</p>
            <p className="share__note">Earliest due {row.earliest} · {row.systems} {row.systems === 1 ? 'system' : 'systems'}</p>
          </div>
          <button type="button" className="button" aria-pressed={selected === row.owner}
            aria-label={'Filter tasks for ' + row.owner} onClick={() => choose(selected === row.owner ? '' : row.owner)}>
            {selected === row.owner ? 'Show all owners' : 'Show tasks'}
          </button>
        </div>
      ))}
      {matches.length > limit && <button type="button" className="button" onClick={() => setLimit(limit + 25)}>Show more owners</button>}
    </details>
    {selected && <div className="portfolio__actions">
      <span>Tasks for <strong>{selected}</strong></span>
      <button type="button" className="button" onClick={() => choose('')}>Clear task owner</button>
      <span className="share__note">Reports and comparisons count all tasks in each matching system.</span>
    </div>}
  </>
}
