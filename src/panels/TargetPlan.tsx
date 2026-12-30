import { useMemo, useState } from 'react'
import { drawingDifferences, type Design, type SettingChange } from '../io/drawingDifferences.ts'
import { targetChanges } from '../io/targetChanges.ts'
import { copyText } from '../io/systemClipboard.ts'
import type { PlanLabel } from '../state/uiCanvas.ts'
import { assumptionCount } from '../canvas/factState.ts'

const statuses = ['Built', 'In progress', 'Planned', 'Under consideration', 'Needs improvement', 'Deprecated']
const actions = { add: 'Add', change: 'Change', remove: 'Remove' }

type Props = {
  current: Design
  target: Design
  currentName: string
  targetName: string
  reverse: boolean
  labels?: readonly PlanLabel[]
  onShow?: (labels: PlanLabel[]) => void
}

function setting({ label, before, after }: SettingChange) {
  return before === undefined || after === undefined ? `${label} differs` : `${label} · ${before} → ${after}`
}

export function TargetPlan({ current, target, currentName, targetName, reverse, labels, onShow }: Props) {
  const { model: before, packs: beforePacks } = current
  const { model: after, packs: afterPacks } = target
  const rows = useMemo(() => targetChanges(drawingDifferences(
    { model: before, packs: beforePacks }, { model: after, packs: afterPacks }, true,
  )), [before, beforePacks, after, afterPacks])
  const [visible, setVisible] = useState(!!labels?.length)
  const [status, setStatus] = useState(() => new Map(labels?.map(label => [label.key, label.status])))
  const [notice, setNotice] = useState('')
  const canMark = rows.some(row => reverse ? row.targetId !== undefined : row.currentId !== undefined)
  const evidence = `Items with assumptions · Current ${assumptionCount(before)} · Target ${assumptionCount(after)}`

  const assigned = visible ? rows.flatMap(row => {
    const value = status.get(row.key)
    return value ? [{ key: row.key, item: `${actions[row.change]} ${row.label}`, status: value }] : []
  }) : []

  async function copy() {
    const lines = rows.map(row => [
      `${actions[row.change]} ${row.kind} · ${row.label}`,
      ...row.settings.map(setting),
      visible && status.get(row.key) ? `Implementation · ${status.get(row.key)}` : '',
    ].filter(Boolean).join(' · '))
    const text = [`Current · ${currentName}`, `Target · ${targetName}`, evidence, 'Design comparison. Verify deployment separately.', ...lines].join('\n')
    setNotice(await copyText(text) ? 'Plan copied.' : 'Could not copy the plan.')
  }

  return (
    <section className="compare__drawing target-plan" aria-label="Transition plan">
      <h3 className="compare__drawing-title">Transition plan</h3>
      <div className="target-counts" role="status">
        <span>{rows.filter(row => row.change === 'add').length} to add</span>
        <span>{rows.filter(row => row.change === 'change').length} to change</span>
        <span>{rows.filter(row => row.change === 'remove').length} to remove</span>
      </div>
      <p>{evidence}</p>
      {rows.length === 0 ? <p>No block, connection or setting differences found.</p> : <>
        <div className="target-tools">
          {canMark && onShow && <button type="button" className="button" onClick={() => onShow(assigned)}>
            Highlight on {reverse ? 'target' : 'current'} diagram
          </button>}
          <button type="button" className="button" onClick={() => void copy()}>Copy plan</button>
          {notice && <span role="status">{notice}</span>}
        </div>
        <label className="target-toggle">
          <input type="checkbox" name="implementation-status" checked={visible} onChange={event => {
            setVisible(event.target.checked)
            setNotice('')
          }} />
          Show implementation status
        </label>
        {visible && <p>These labels are temporary. Copy the plan to keep them before closing, swapping roles or editing.</p>}
        <ul className="compare__list">
          {rows.map(row => (
            <li className="target-row" key={row.key}>
              <div>
                <span className="compare__about">{actions[row.change]} {row.kind}</span>
                <strong>{row.label}</strong>
                {row.settings.map((change, i) => <div key={i}>{setting(change)}</div>)}
              </div>
              {visible && <select name="change-status" className="text-input" aria-label={`Implementation status for ${actions[row.change]} ${row.label}`}
                value={status.get(row.key) ?? ''} onChange={event => {
                  setStatus(new Map(status).set(row.key, event.target.value))
                  setNotice('')
                }}>
                <option value="">Unspecified</option>
                {statuses.map(value => <option key={value}>{value}</option>)}
              </select>}
            </li>
          ))}
        </ul>
      </>}
      <p className="compare__about">Matching uses names, types and connection endpoints. A rename can appear as a removal and an addition. Settings include diagram defaults. Verify deployment separately.</p>
    </section>
  )
}
