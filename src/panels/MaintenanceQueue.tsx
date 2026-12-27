import { useMemo, useState } from 'react'
import { blockerWords, questionWords } from '../io/reviewCounts.ts'
import { MAINTENANCE_CATEGORIES, MAINTENANCE_LABEL, maintenanceQueueOf, visibleLines, type MaintenanceCategory, type MaintenanceLine } from '../io/maintenanceQueue.ts'
import type { Lens } from '../io/navLink.ts'
import type { PortfolioRow } from '../io/portfolio.ts'
import './maintenanceQueue.css'

/** How many lines the queue draws before it offers the rest, so a wide portfolio never draws the
    whole of itself at once. */
const LINE_LIMIT = 25

/*
 * The maintenance queue: the work a portfolio's scan already found, one compact line per drawing,
 * with its reasons grouped so each opens the drawing at the lens that answers it. Filtering and
 * the bound are the only states here; the facts come from the scan alone.
 */

/** Shows one line: what the drawing is, what the scan knows of it, and the reasons as presses. */
function QueueLine({ line, opening, onOpen }: {
  line: MaintenanceLine
  opening: boolean
  onOpen: (diagram: string, lens: Lens) => void
}) {
  return (
    <li className="queue__line" data-key={line.key}>
      <div className="queue__what">
        <strong className="queue__drawing">{line.drawingName}</strong>
        <span className="queue__system">
          {line.systemName}
          {line.version !== undefined && ` · v${line.version}`}
          {line.publishedAt !== undefined && ` · published ${line.publishedAt.slice(0, 10)}`}
        </span>
        <span className="queue__counts">{questionWords(line.counts)} · CI blockers · {blockerWords(line.counts)}</span>
      </div>
      <div className="queue__reasons">
        {line.reasons.map((reason) => (
          <button
            key={`${reason.category}:${reason.words}`}
            type="button"
            className="queue__reason"
            disabled={opening}
            onClick={() => onOpen(line.diagramId, reason.lens)}
          >
            {reason.words}
          </button>
        ))}
      </div>
    </li>
  )
}

/** The maintenance queue of the rows the portfolio sheet shows: compact, filterable, keyboard
    reachable, and bounded in what it draws at once. */
export function MaintenanceQueue({ rows, opening, open, complete }: {
  rows: readonly PortfolioRow[]
  /** True while a drawing the queue asked for is still opening: every press rests until then. */
  opening: boolean
  open: (row: PortfolioRow, diagram: string, lens: Lens) => Promise<void>
  /** False when the scan could not read everything it listed, so what is missing is not clean. */
  complete: boolean
}) {
  const queue = useMemo(() => maintenanceQueueOf(rows), [rows])
  const bySystem = useMemo(() => new Map(rows.map((row) => [row.system.id, row])), [rows])
  const [hidden, setHidden] = useState<MaintenanceCategory[]>([])
  // The bound belongs to the rows it was widened for: new rows start the queue folded again.
  const [bound, setBound] = useState<{ rows: readonly PortfolioRow[]; limit: number }>({ rows, limit: LINE_LIMIT })
  const limit = bound.rows === rows ? bound.limit : LINE_LIMIT
  const shown = useMemo(() => visibleLines(queue, hidden), [queue, hidden])
  const visible = shown.slice(0, limit)

  const toggle = (category: MaintenanceCategory) =>
    setHidden((at) => (at.includes(category) ? at.filter((one) => one !== category) : [...at, category]))

  const openLine = (line: MaintenanceLine) => (diagram: string, lens: Lens) => {
    const row = bySystem.get(line.systemId)
    if (row && !opening) void open(row, diagram, lens)
  }

  return (
    <section className="queue" aria-label="Maintenance queue">
      <details>
        <summary>Maintenance queue · {shown.length} items · {hidden.length ? hidden.length + ' reasons hidden' : 'All reasons'}</summary>
      <div className="queue__filters" role="group" aria-label="Reasons to show">
        {MAINTENANCE_CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            className="queue__filter"
            aria-pressed={!hidden.includes(category)}
            onClick={() => toggle(category)}
          >
            {MAINTENANCE_LABEL[category]}
          </button>
        ))}
      </div>
      </details>
      {!complete && <p className="queue__partial" role="status">This queue covers only the diagrams we could read.</p>}
      {shown.length === 0 ? (
        <p className="queue__empty">{complete ? 'No matching maintenance items.' : 'No matching items in the partial scan.'}</p>
      ) : (
        <>
          <ul className="queue__lines">
            {visible.map((line) => (
              <QueueLine key={line.key} line={line} opening={opening} onOpen={openLine(line)} />
            ))}
          </ul>
          {shown.length > visible.length && (
            <button type="button" className="queue__more" onClick={() => setBound({ rows, limit: limit + LINE_LIMIT })}>
              Show {Math.min(LINE_LIMIT, shown.length - visible.length)} more of {shown.length}
            </button>
          )}
        </>
      )}
    </section>
  )
}
