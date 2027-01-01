import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { PlanSync } from './planSync.ts'
import { RevisionComparison, type PickedChange } from './RevisionComparison.tsx'
import { selectiveRestore } from '../io/selectiveRestore.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import type { PlanSnapshot } from '../io/targetHistory.ts'
import { implementationProgress } from '../model/implementationProgress.ts'

type Revision = NonNullable<PlanBundle['revisions']>[number]

function RevisionPreview({ revision, number, close }: { revision: Revision; number: number; close: () => void }) {
  const sync = useContext(PlanSync)
  const restore = sync?.restoreRevision
  const [confirm, setConfirm] = useState(false)
  const [picked, setPicked] = useState<PickedChange>()
  const [preview, setPreview] = useState<ReturnType<typeof selectiveRestore>>()
  function choose(selection?: PickedChange) {
    setError('')
    setPicked(selection)
  }
  function review() {
    setError('')
    try {
      setPreview(picked && sync?.bundle ? selectiveRestore(sync.bundle, revision, picked) : undefined)
      setConfirm(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This selection cannot be restored separately.')
    }
  }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const title = useRef<HTMLElement>(null)
  const warning = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const anchor = confirm ? warning.current : title.current
    anchor?.focus({ preventScroll: true })
    anchor?.scrollIntoView({ block: confirm ? 'center' : 'start' })
  }, [confirm])
  async function apply() {
    if (!restore || saving) return
    setSaving(true)
    try {
      await restore(revision.id, picked)
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not restore. Download the drawings or try again.')
      setSaving(false)
    }
  }
  return <section aria-label="Revision preview" className="target-picker">
    <strong ref={title} tabIndex={-1}>Preview · Revision #{number}</strong>
    {sync?.bundle && <RevisionComparison key={confirm ? 'confirm' : 'compare'} open={sync.bundle}
      saved={preview ?? revision} number={number} choose={restore && !confirm ? choose : undefined} partial={preview && picked?.side} />}
    {confirm && <p ref={warning} tabIndex={-1} className="plan-warning">
      {picked ? <>{picked.setting !== undefined ? 'Restore ' + (picked.kind === 'connection' && ['interaction', 'call'].includes(picked.setting) ? 'interaction and call' : picked.setting) + ' for' : picked.change === 'removed' ? 'Remove' : 'Restore'} “{picked.label}” on {picked.side === 'current' ? 'Current' : 'Target'} only? The other drawing stays unchanged.</>
        : <>Restore both drawings from #{number}? Current becomes “{revision.current.name}” and Target becomes “{revision.target.name}”.</>} Statuses start fresh. The previous drawings stay in history. This saves locally and syncs when online.</p>}
    {error && <p role="alert">{error}</p>}
    {!restore && !saving && <p>Resolve pending changes and open an editable account plan to restore.</p>}
    <div className="target-tools">
      <button type="button" className="button" disabled={saving} onClick={close}>Cancel preview</button>
      {confirm && <button type="button" className="button" disabled={saving} onClick={() => {
        choose()
        setPreview(undefined)
        setConfirm(false)
      }}>Back to changes</button>}
      <button key={confirm ? 'confirm' : 'preview'} type="button" className="button button--primary" disabled={!restore || saving}
        onClick={() => confirm ? void apply() : review()}>
        {saving ? 'Restoring…' : confirm ? 'Confirm restore' : picked ? 'Review selection' : 'Restore as new revision'}
      </button>
    </div>
  </section>
}

export function PlanHistory({ history, clear, busy, account }: { account?: boolean; history: PlanSnapshot[]; clear: () => void; busy: boolean }) {
  const [confirm, setConfirm] = useState(false)
  const [preview, setPreview] = useState<string>()
  const sync = useContext(PlanSync)
  const revisions = account ? sync?.bundle?.revisions : undefined
  return <details className="plan-history">
    <summary>Plan history ({history.length})</summary>
    <p>Newest first. Only reported statuses count toward progress.</p>
    {account && <p>Up to five earlier drawing pairs are available within the 700 KB plan limit. Entries without a preview keep their progress reports.</p>}
    {history.map((entry, index) => {
      const revision = revisions?.find(row => row.id === entry.id)
      const previous = history[index + 1]
      const same = previous && previous.current === entry.current && previous.target === entry.target
      const progress = implementationProgress(same ? previous.items : [], entry.items)
      return <section key={entry.id}>
        <strong>#{history.length - index} · {new Date(entry.at).toLocaleString()}</strong>
        <p>{progress.total} changes · {progress.built} built · {progress.inProgress} in progress · {progress.unspecified} unspecified</p>
        {previous && !same && <p>New diagram revision. Statuses start fresh.</p>}
        {same && progress.changes.map((change, i) => <p key={i}>{change.item} · {change.before} → {change.after}</p>)}
        {revision && (preview === entry.id
          ? <RevisionPreview revision={revision} number={history.length - index} close={() => setPreview(undefined)} />
          : <div className="target-tools"><button className="button" type="button"
              onClick={() => { setConfirm(false); setPreview(entry.id) }}>Preview revision</button></div>)}
        <details>
          <summary>Saved changes</summary>
          <p>Current {entry.current.slice(7, 15)} → Target {entry.target.slice(7, 15)}</p>
          {entry.items.map(item => <p key={item.key}>{item.item} · {item.status || 'Unspecified'}</p>)}
        </details>
      </section>
    })}
    {!preview && (confirm ? <>
      <p>Remove this plan and its history from {account ? 'your account' : 'this browser'}?{account && ' Other devices may retain offline copies.'} Local diagrams stay in your Library. This cannot be undone.</p>
      <div className="target-tools">
        <button className="button" type="button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button className="button" type="button" disabled={busy} onClick={clear}>{account ? 'Remove account plan' : 'Remove saved plan'}</button>
      </div>
    </> : <button className="button" type="button" disabled={busy} onClick={() => setConfirm(true)}>{account ? 'Delete from account' : 'Forget plan'}</button>)}
  </details>
}
