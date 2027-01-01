import { useMemo, useRef, useState } from 'react'
import type { PlanBundle } from '../io/planBundle.ts'
import { revisionDiff, type RevisionRow } from '../io/revisionDiff.ts'
import { revisionPicture, revisionViews } from '../io/revisionPicture.ts'
import { changedSettings, type Selection } from '../io/selectiveRestore.ts'
import { settingName, type PickedChange } from './revisionChoice.ts'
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

type ChoiceProps = { picked: PickedChange[]; choose?: (changes: PickedChange[]) => void; partial: boolean }
const matches = (choice: Selection, row: RevisionRow, side: Side) =>
  choice.side === side && choice.id === row.id && choice.kind === row.kind

export function RevisionComparison({ open, saved, number, choose, picked, partial }: ChoiceProps & {
  open: Pair; saved: Pair; number: number
}) {
  const { current: now, target: goal } = open
  const { current: earlier, target: earlierGoal } = saved
  const diffs = useMemo(() => ({
    current: compare(now, earlier), target: compare(goal, earlierGoal),
  }), [now, earlier, goal, earlierGoal])
  const [side, setSide] = useState<Side>(diffs.current.count || !diffs.target.count ? 'current' : 'target')
  return <section className="target-picker revision-compare" aria-label="Revision comparison">
    <p>{partial ? 'Preview of the selected changes and their dependencies' : choose
      ? 'Select changes on either drawing, or leave all rows unselected to restore both drawings.'
      : 'Compare both drawings before restoring.'}</p>
    <div className="target-tools plan-controls">
      {(['current', 'target'] as const).map(key => <button key={key} type="button"
        className={side === key ? 'button button--primary' : 'button'} aria-pressed={side === key}
        onClick={() => setSide(key)}>{key === 'current' ? 'Current' : 'Target'}<span aria-hidden="true"> · {diffs[key].count}</span></button>)}
    </div>
    <DrawingComparison key={side} picked={picked} choose={choose} side={side} partial={partial} open={open[side]} saved={saved[side]} number={number} diff={diffs[side]} />
  </section>
}

function DrawingComparison({ open, saved, number, diff, side, choose, picked, partial }: ChoiceProps & {
  side: Side
  open: Drawing; saved: Drawing; number: number; diff: ReturnType<typeof compare>
}) {
  const panes = useRef<(HTMLDivElement | null)[]>([])
  const [zoom, setZoom] = useState(1)
  const [selected, select] = useState<RevisionRow>()
  const { rows, notes } = diff
  const onSide = picked.filter(entry => entry.side === side)
  const selections = new Map<string, PickedChange[]>()
  for (const entry of onSide) {
    const key = entry.kind + ':' + entry.id
    selections.set(key, [...(selections.get(key) ?? []), entry])
  }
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
        const title = index ? partial ? 'After selection' : 'After restore · #' + number : 'Open drawing'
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
      {rows.map(row => {
        const key = row.kind + ':' + row.id
        const choices = selections.get(key)
        const active = choose ? !!choices : selected === row
        function update(settings: (string | undefined)[]) {
          const keep = picked.filter(change => !matches(change, row, side))
          choose?.([...keep, ...settings.map(setting => ({ ...row, side, setting }))])
        }
        return <div key={key} className="revision-choice">
          <button type="button" aria-pressed={active} onClick={() => {
            focus(active ? undefined : row)
            update(active ? [] : [undefined])
          }}>
            {choose && <span className="revision-check" aria-hidden="true">{active ? '✓' : ''}</span>}
            <b data-change={row.change} aria-hidden="true">{marks[row.change]}</b>
            <span><strong>{row.label}</strong> · {row.kind} {row.change}
              {!!row.details.length && <small>{row.details.join(' · ')}</small>}</span>
          </button>
          {choose && choices && row.change === 'changed' && <Scope open={open} saved={saved}
            row={row} choices={choices} update={update} />}
        </div>
      })}
    </div>}
    {choose && !!picked.length && <div className="target-tools revision-summary">
      <strong role="status">{picked.length} selected · {picked.filter(entry => entry.side === 'current').length} Current · {picked.filter(entry => entry.side === 'target').length} Target</strong>
      <button className="button" type="button" onClick={() => { focus(); choose([]) }}>Clear selection</button>
    </div>}
    {!partial && <div className="target-tools">
      <button className="button" type="button" onClick={() => downloadDiagram(saved.model, saved.name)}>Download diagram</button>
      <span>Revision #{number} · {saved.model.nodes.length} blocks · {saved.model.edges.length} connections</span>
    </div>}
  </>
}


function Scope({ open, saved, row, choices, update }: {
  open: Drawing; saved: Drawing; row: RevisionRow; choices: PickedChange[]; update: (settings: (string | undefined)[]) => void
}) {
  const settings = changedSettings(open.model, saved.model, row)
  if (!settings.length) return null
  const first = choices[0]?.setting
  const selected = choices.map(entry => entry.setting)
  return <div className="revision-scope">
    <label>Restore from this {row.kind}
      <select name="restore-scope" className="text-input" value={first === undefined ? '' : settings.indexOf(first)}
        onChange={event => update([settings[event.target.selectedIndex - 1]])}>
        <option value="">Entire {row.kind}</option>
        {settings.map((key, i) => <option value={i} key={key}>Only {settingName(row.kind, key)}</option>)}
      </select>
    </label>
    {first !== undefined && settings.length > 1 && <fieldset>
      <legend>Also include</legend>
      {settings.filter(key => key !== first).map(key => <label key={key}>
        <input name="additional-setting" type="checkbox" checked={selected.includes(key)}
          onChange={event => update(event.target.checked ? [...selected, key] : selected.filter(item => item !== key))} />
        {settingName(row.kind, key)}
      </label>)}
    </fieldset>}
  </div>
}
