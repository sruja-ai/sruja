import { useMemo, useState } from 'react'
import type { PortfolioSystem } from '../io/portfolio.ts'
import { taskAgenda, type AgendaItem, type TaskPeriod } from '../io/taskAgenda.ts'
import { useUi } from '../state/ui.ts'

type Visit = (origin: HTMLButtonElement) => void

export function TaskDiscussion({ share, title, thread, owner, due, version, visit }: AgendaItem & { visit: Visit }) {
  if (!thread || import.meta.env.VITE_TEAM_DISCUSSION !== '1') return null
  return <button type="button" className="button" aria-label={`View discussion · ${title} · ${owner} · due ${due} · v${version}`}
    onClick={event => {
      visit(event.currentTarget)
      useUi.getState().setDiscussion(true, { share, title, thread })
    }}>View discussion</button>
}

type Props = {
  systems: PortfolioSystem[]
  at: number
  owner: string
  complete: boolean
  visit: Visit
  overdueOnly: boolean
}

export function TaskAgenda({ systems, at, owner, complete, overdueOnly, visit }: Props) {
  const [period, setPeriod] = useState<TaskPeriod>('all')
  const [limit, setLimit] = useState(25)
  const range = overdueOnly ? 'overdue' : period
  const { items, today, through, unavailable, unscanned } = useMemo(
    () => taskAgenda(systems, at, owner, range), [systems, at, owner, range],
  )
  const partial = !complete || unavailable + unscanned > 0
  return (
    <details className="task-agenda">
      <summary>Follow-ups by due date · {items.length} matching{partial && ' · Partial scan'}</summary>
      {overdueOnly ? <p>Showing only overdue tasks from the filter above.</p> :
        <label className="field">Due dates in this list
          <select name="task-period" className="text-input" value={period} onChange={event => {
            setPeriod(event.target.value as TaskPeriod)
            setLimit(25)
          }}>
            <option value="all">All open tasks</option>
            <option value="overdue">Overdue</option>
            <option value="today">Due today</option>
            <option value="week">Next 7 days, starting tomorrow</option>
          </select>
        </label>}
      <p className="share__note">As of {today}{range === 'week' && ' · through ' + through}. Changing dates here leaves reports and totals unchanged.</p>
      {partial && <p className="share__note is-warning">Some scan data is missing.
        {unavailable + unscanned > 0 && <span> Task lists · {unavailable} unavailable · {unscanned} unscanned.</span>}</p>}
      <p role="status">{items.length ? `${items.length} matching ${items.length === 1 ? 'task' : 'tasks'}` : 'No matching tasks in the available lists.'}</p>
      {items.slice(0, limit).map((item, index) => (
        <div className="portfolio__workload" key={JSON.stringify([item.share, item.thread ?? index])}>
          <div>
            <strong>{item.due < today ? 'Overdue' : item.due === today ? 'Today' : 'Upcoming'} · <time dateTime={item.due}>{item.due}</time></strong>
            <p>{item.owner} · {item.title} · v{item.version}</p>
          </div>
          <TaskDiscussion {...item} visit={visit} />
        </div>
      ))}
      {limit < items.length && <button type="button" className="button" onClick={() => setLimit(limit + 25)}>Show more tasks ({items.length - limit} left)</button>}
    </details>
  )
}
