import { useContext, useMemo, useState } from 'react'
import { drawingDifferences, type Design } from '../io/drawingDifferences.ts'
import { actions, itemLabel, setting, targetChanges } from '../io/targetChanges.ts'
import { copyText } from '../io/systemClipboard.ts'
import type { PlanLabel } from '../state/uiCanvas.ts'
import { assumptionCount } from '../canvas/factState.ts'
import type { PlanPair } from '../io/targetHistory.ts'
import { implementationProgress, implementationStatuses } from '../model/implementationProgress.ts'
import { ResolveProgress } from './ResolveProgress.tsx'
import { PlanSync } from './planSync.ts'
import { PlanHistory } from './PlanHistory.tsx'
import { useTargetHistory } from './useTargetHistory.ts'

type Props = {
  pair?: PlanPair
  onSaved?: () => void
  current: Design
  target: Design
  currentName: string
  targetName: string
  reverse: boolean
  labels?: readonly PlanLabel[]
  onShow?: (labels: PlanLabel[]) => void
}

export function TargetPlan({ pair, onSaved, current, target, currentName, targetName, reverse, labels, onShow }: Props) {
  const { model: before, packs: beforePacks } = current
  const { model: after, packs: afterPacks } = target
  const rows = useMemo(() => targetChanges(drawingDifferences(
    { model: before, packs: beforePacks }, { model: after, packs: afterPacks }, true,
  )), [before, beforePacks, after, afterPacks])
  const sync = useContext(PlanSync)
  const localPlan = useTargetHistory(pair, before, after, onSaved)
  const cloud = sync?.bundle
  const engine = sync?.engine
  const live = engine?.read()
  const { ready, history, latest, stale, error } = cloud ? {
    ready: true, history: cloud.history, latest: cloud.history[0], stale: false, error: sync?.editingDesign && !live?.removed ? undefined : live?.error,
  } : localPlan
  const busy = localPlan.busy || !!sync?.busy
  const [destination, setDestination] = useState('')
  const selected = sync?.plans?.find(plan => plan.id === destination)
  const [show, setVisible] = useState<boolean>()
  const [draft, setDraft] = useState<{ before: Design['model']; after: Design['model']; values: Map<string, string> }>()
  const saved = stale ? undefined : latest
  const local = draft?.before === before && draft.after === after ? draft.values : undefined
  const status = local ?? new Map((live?.draft ?? saved?.items ?? labels ?? []).map(label => [label.key, label.status]))
  const visible = show ?? [...status.values()].some(Boolean)
  const items = rows.map(row => ({
    key: row.key,
    item: itemLabel(row),
    status: status.get(row.key) ?? '',
  }))
  const progress = implementationProgress(saved?.items ?? [], items)
  const remaining = [...implementationStatuses.slice(1), ''].flatMap(value => {
    const count = items.filter(item => item.status === value).length
    return count ? [count + ' ' + (value || 'Unspecified').toLowerCase()] : []
  })
  const changed = cloud ? !!live?.draft : !saved || JSON.stringify(items) !== JSON.stringify(saved.items)
  const saveBeforeHighlight = !!latest && !!local && changed
  const [notice, setNotice] = useState('')
  const canMark = rows.some(row => reverse ? row.targetId !== undefined : row.currentId !== undefined)
  const evidence = `Items with assumptions · Current ${assumptionCount(before)} · Target ${assumptionCount(after)}`

  const assigned = visible ? rows.flatMap(row => {
    const value = status.get(row.key)
    return value ? [{ key: row.key, item: `${actions[row.change]} ${row.label}`, status: value }] : []
  }) : []

  async function save(clear: boolean) {
    setNotice('')
    if (engine && sync) {
      if (clear) await sync.remove()
      else await engine.save()
      return
    }
    if (await localPlan.persist(clear ? null : items)) {
      setDraft({ before, after, values: status })
      setNotice(clear ? 'Plan removed. The open changes are unsaved.' : '')
    }
  }

  async function copy() {
    const lines = rows.map(row => [
      `${actions[row.change]} ${row.kind} · ${row.label}`,
      ...row.settings.map(setting),
      (visible || cloud) && status.get(row.key) ? `Implementation · ${status.get(row.key)}` : '',
    ].filter(Boolean).join(' · '))
    if (live?.earlier) {
      const earlier = live.earlier.map(item => item.item + ' · ' + (item.status || 'Unspecified'))
      setNotice(await copyText(earlier.join('\n')) ? 'Earlier edits copied.' : 'Could not copy edits.')
      return
    }
    const text = [`Current · ${currentName}`, `Target · ${targetName}`, evidence, 'Design comparison. Verify deployment separately.', ...lines].join('\n')
    setNotice(await copyText(text) ? 'Plan copied.' : 'Could not copy the plan.')
  }

  return (
    <section className="compare__drawing target-plan" aria-label="Transition plan">
      <div className="target-counts" role="status">
        <h3 className="compare__drawing-title">Transition plan</h3>
        <span>{rows.filter(row => row.change === 'add').length} to add</span>
        <span>{rows.filter(row => row.change === 'change').length} to change</span>
        <span>{rows.filter(row => row.change === 'remove').length} to remove</span>
      </div>
      <p>{evidence}</p>
      {stale && <p className="plan-warning">A diagram changed. Review the changes again. Earlier statuses are in plan history.</p>}
      {rows.length > 0 && <p className="plan-progress" aria-live="polite">
        {progress.unspecified === progress.total ? 'No implementation statuses reported.' : <>
          <strong>{progress.built} of {progress.total} built</strong>{remaining.map(text => <span key={text}> · {text}</span>)} · Self-reported
        </>}
      </p>}
      {(pair || cloud) && !sync?.editingDesign && !live?.pending && !live?.removed && !live?.invalid && !(cloud && error && !changed) && <div className="target-tools">
        <button type="button" className="button button--primary" disabled={!ready || busy || !changed} onClick={() => void save(false)}>
          {busy ? 'Saving…' : cloud ? (error ? 'Retry sync' : 'Sync progress') : latest ? 'Save progress' : 'Save plan'}
        </button>
        {ready && !error && <span role="status">{changed ? (cloud ? 'Syncing…' : 'Unsaved · This browser only')
          : (live?.plan.fromDevice ? 'Saved copy · ' : cloud ? 'Synced · ' : 'Saved locally · ') + new Date(latest!.at).toLocaleString()}</span>}
      </div>}
      {sync && pair && !changed && <details key={sync.identity} className="plan-history">
        <summary>Sync across devices</summary>
        <p>Save both diagrams, notes and plan history to {sync.identity}. The Sruja service can read them. Nested diagrams stay here.</p>
        <p>Continue in the account plan on any device. Local copies stay separate.</p>
        {!sync.plans && <button type="button" className="button" disabled={busy} onClick={sync.browse}>Find existing plan</button>}
        {!!sync.plans?.length && <label className="target-resume">Destination
          <select name="account-destination" className="text-input" value={selected?.id ?? ''} disabled={busy} onChange={event => setDestination(event.target.value)}>
            <option value="">New account plan</option>
            {sync.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {new Date(plan.at).toLocaleString()}</option>)}
          </select>
        </label>}
        {selected && <p>Replace the two account diagrams with these revisions and keep earlier progress in history.</p>}
        <button type="button" className="button button--primary" disabled={busy} onClick={() => sync.upload({
          current: { name: currentName, model: before }, target: { name: targetName, model: after }, history,
        }, selected)}>{selected ? 'Update account plan' : 'Create account plan'}</button>
      </details>}
      {engine && live?.pending && <ResolveProgress key={live.pending.remote.info.version} sync={engine} />}
      {live?.earlier && <button type="button" className="button" onClick={() => void copy()}>Copy earlier edits</button>}
      {live?.storageError && <p role="alert">Could not update offline storage. Check for changes in another tab and copy your edits before leaving.</p>}
      {error && !live?.storageError && <p role="alert">{error}</p>}
      {engine && error && !live?.removed && !changed && <button className="button" type="button" onClick={() => void engine.refresh()}>Retry sync</button>}
      {notice && <span role="status">{notice}</span>}
      {cloud && sync?.restored && <p role="status" className="plan-progress">
        {sync.restored === 'device' ? 'Restored on this device. Account sync pending.' : 'Restored to your account as a new revision.'} Earlier drawings are in Plan history.
      </p>}
      {history.length > 0 && <PlanHistory key={(cloud ? 'account-' : 'local-') + latest?.id} account={!!cloud} history={history} busy={busy || !!live?.plan.fromDevice || (!!cloud && changed) || !!live?.pending || !!live?.removed || !!live?.storageError} clear={() => void save(true)} />}
      {rows.length === 0 ? <p>No block, connection or setting differences found.</p> : <>
        <label className="target-toggle">
          <input type="checkbox" name="implementation-status" checked={visible} onChange={event => {
            setVisible(event.target.checked)
            setNotice('')
          }} />
          Show implementation status
        </label>
        {changed && (local || labels) && <p>Save before closing or switching diagrams.</p>}
        <ul className="compare__list">
          {rows.map(row => (
            <li className="target-row" key={row.key}>
              <div>
                <span className="compare__about">{actions[row.change]} {row.kind}</span>
                <strong>{row.label}</strong>
                {row.settings.map((change, i) => <div key={i}>{setting(change)}</div>)}
              </div>
              {visible && <select name="change-status" className="text-input" aria-label={`Implementation status for ${actions[row.change]} ${row.label}`}
                disabled={busy || live?.invalid || !!live?.pending || !!(live?.draft && error && !live.offline) || live?.removed || (!!pair && !ready && !error)} value={status.get(row.key) ?? ''} onChange={event => {
                  if (engine) engine.edit(row.key, event.target.value)
                  else setDraft({ before, after, values: new Map(status).set(row.key, event.target.value) })
                  setNotice('')
                }}>
                <option value="">Unspecified</option>
                {implementationStatuses.map(value => <option key={value}>{value}</option>)}
              </select>}
            </li>
          ))}
        </ul>
        {saveBeforeHighlight && canMark && onShow && <p>Save progress before highlighting these changes.</p>}
        <div className="target-tools">
          {canMark && onShow && <button type="button" className="button" disabled={busy || saveBeforeHighlight} onClick={() => onShow(assigned)}>
            Highlight on {reverse ? 'target' : 'current'} diagram
          </button>}
          {!live?.earlier && <button type="button" className="button" onClick={() => void copy()}>Copy plan</button>}
        </div>
      </>}
      <p className="compare__about">Matching uses names, types and connection endpoints. A rename can appear as a removal and an addition. Settings include diagram defaults. Verify deployment separately.</p>
    </section>
  )
}
