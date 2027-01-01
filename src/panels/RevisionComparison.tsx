import { useMemo, useRef, useState } from 'react'
import type { PlanBundle } from '../io/planBundle.ts'
import { revisionDiff, type RevisionRow } from '../io/revisionDiff.ts'
import { revisionPicture, revisionViews } from '../io/revisionPicture.ts'
import { downloadDiagram } from '../io/importExport.ts'
import './revisionComparison.css'

type Side = 'current' | 'target'
type Drawing = PlanBundle['current']
type Pair = Pick<PlanBundle, Side>
const marks = { added: '+', removed: '−', changed: 'Δ' }

function compare(open: Drawing, saved: Drawing) {
  const { rows, other } = revisionDiff(open.model, saved.model)
  const notes = open.name === saved.name ? other : ['Drawing name changed', ...other]
  return { rows, notes, count: rows.length + notes.length }
}

export function RevisionComparison({ open, saved, number }: { open: Pair; saved: Pair; number: number }) {
  const { current: now, target: goal } = open
  const { current: earlier, target: earlierGoal } = saved
  const diffs = useMemo(() => ({
    current: compare(now, earlier), target: compare(goal, earlierGoal),
  }), [now, earlier, goal, earlierGoal])
  const [side, setSide] = useState<Side>(diffs.current.count || !diffs.target.count ? 'current' : 'target')
  return <section className="target-picker revision-compare" aria-label="Revision comparison">
    <p>Changes if you restore both drawings</p>
    <div className="target-tools plan-controls">
      {(['current', 'target'] as const).map(key => <button key={key} type="button"
        className={side === key ? 'button button--primary' : 'button'} aria-pressed={side === key}
        onClick={() => setSide(key)}>{key === 'current' ? 'Current' : 'Target'}<span aria-hidden="true"> · {diffs[key].count}</span></button>)}
    </div>
    <DrawingComparison key={side} open={open[side]} saved={saved[side]} number={number} diff={diffs[side]} />
  </section>
}

function DrawingComparison({ open, saved, number, diff }: {
  open: Drawing; saved: Drawing; number: number; diff: ReturnType<typeof compare>
}) {
  const panes = useRef<(HTMLDivElement | null)[]>([])
  const [zoom, setZoom] = useState(1)
  const [selected, select] = useState<RevisionRow>()
  const { rows, notes } = diff
  const left = useMemo(() => revisionPicture(open.model, rows), [open, rows])
  const right = useMemo(() => revisionPicture(saved.model, rows), [saved, rows])
  const views = useMemo(() => revisionViews(left, right, selected), [left, right, selected])
  const counts = (['added', 'removed', 'changed'] as const).map(change => ({
    change, count: rows.filter(row => row.change === change).length,
  }))
  function focus(row?: RevisionRow) {
    setZoom(1)
    select(row)
    for (const pane of panes.current) pane?.scrollTo(0, 0)
  }
  return <>
    <div className="revision-key" role="status">
      {counts.map(({ change, count }) => count > 0 && <span key={change} data-change={change}>
        <b aria-hidden="true">{marks[change]}</b> {count} {change}
      </span>)}
      {!diff.count && <span>No drawing changes</span>}
      {notes.map(note => <span key={note}>{note}</span>)}
    </div>
    <div className="revision-pair">
      {[open, saved].map((drawing, index) => {
        const title = index ? 'After restore · #' + number : 'Open drawing'
        return <div key={title}>
          <strong>{title}{selected?.change === (index ? 'removed' : 'added') && ' · Item absent'}</strong>
          <div className="plan-artwork" data-theme="light" tabIndex={0} role="region" aria-label={title}
            ref={element => { panes.current[index] = element }}
            onScroll={({ currentTarget }) => {
              const peer = panes.current[1 - index]
              if (peer && (peer.scrollLeft !== currentTarget.scrollLeft || peer.scrollTop !== currentTarget.scrollTop)) {
                peer.scrollTo(currentTarget.scrollLeft, currentTarget.scrollTop)
              }
            }}>
            <img src={views[index]} alt={drawing.name + ' · ' + title} style={{ width: zoom * 100 + '%' }} />
          </div>
          <span>{drawing.name}</span>
        </div>
      })}
    </div>
    <div className="target-tools revision-actions">
      <button className="button" type="button" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>Zoom out</button>
      <button className="button" type="button" disabled={zoom === 8} onClick={() => setZoom(zoom * 2)}>Zoom in</button>
      {selected && <button className="button" type="button" onClick={() => focus()}>Show all</button>}
    </div>
    {!!rows.length && <div className="revision-changes" aria-label="Drawing changes" role="group">
      {rows.map(row => <button key={row.kind + ':' + row.id} type="button" aria-pressed={selected === row}
        onClick={() => focus(selected === row ? undefined : row)}>
        <b data-change={row.change} aria-hidden="true">{marks[row.change]}</b>
        <span><strong>{row.label}</strong> · {row.kind} {row.change}
          {!!row.details.length && <small>{row.details.join(' · ')}</small>}</span>
      </button>)}
    </div>}
    <div className="target-tools">
      <button className="button" type="button" onClick={() => downloadDiagram(saved.model, saved.name)}>Download diagram</button>
      <span>Revision #{number} · {saved.model.nodes.length} blocks · {saved.model.edges.length} connections</span>
    </div>
  </>
}
