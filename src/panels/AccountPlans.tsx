import { useState, useEffect, useSyncExternalStore, type RefObject, type ReactNode } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { listPlans, openPlan, removePlan, syncPlan, updatePlan, type AccountPlan, type PlanInfo } from '../io/accountPlans.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import { OfflineAccess } from './OfflineAccess.tsx'
import { PlanDrawings } from './PlanDrawings.tsx'
import { OfflineEdits } from './OfflineEdits.tsx'
import { ProgressSync } from '../io/progressSync.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { signedInAs, useAccount } from '../state/account.ts'
import { ComparisonResult } from './ComparisonResult.tsx'
import { SignInButtons } from './SignInButtons.tsx'
import { PlanSync } from './planSync.ts'

type Props = { children: ReactNode; guardRef: RefObject<(() => boolean) | null> }
const noPlan = () => undefined
const noSubscribe = () => () => {}
type View = {
  session: { uid: string }
  plans?: PlanInfo[]
  active?: ProgressSync
  busy?: boolean
  error?: string
  unreadable?: PlanInfo
  confirming?: boolean
}

export function AccountPlans({ children, guardRef }: Props) {
  if (!sharingOn() || !firebaseAuth().available) return children
  return <Connected guardRef={guardRef}>{children}</Connected>
}

function Connected({ children, guardRef }: Props) {
  const { account } = useAccount()
  const who = signedInAs(account)
  const uid = who?.uid ?? ''
  const identity = who?.email ?? 'your account'
  const [drawings, setDrawings] = useState(false)
  const [view, setView] = useState<View>({ session: { uid } })
  // Reset only the account shelf. Keep the local editor mounted while Firebase restores a session.
  if (view.session.uid !== uid) setView({ session: { uid } })
  const { session, plans, active, busy = false, error, unreadable, confirming } = view
  function update(patch: Partial<Omit<View, 'session'>>) {
    setView(current => current.session === session ? { ...current, ...patch } : current)
  }

  async function run(action: () => Promise<void>, opening?: PlanInfo) {
    if (busy || !uid) return false
    update({ busy: true, error: '', unreadable: undefined, confirming: false })
    try {
      await action()
      return true
    } catch (reason) {
      update({ error: reason instanceof Error ? reason.message : 'Could not sync this plan.', unreadable: opening })
      return false
    } finally {
      update({ busy: false })
    }
  }
  async function show(plan: AccountPlan) {
    setDrawings(false)
    update({ active: await ProgressSync.restore(uid, plan), plans: undefined })
  }
  const progress = useSyncExternalStore(active?.subscribe ?? noSubscribe, active?.read ?? noPlan)
  const bundle = progress?.plan.bundle
  useEffect(() => {
    if (!active) return
    const stop = active.start()
    guardRef.current = () => {
      const current = active.read()
      if (current.durable) return true
      if (current.saving) return false
      if (!current.draft) return true
      if (!current.storageError) return false
      return window.confirm('Leave without saving the latest edit? Earlier device edits may still sync.')
    }
    return () => {
      guardRef.current = null
      stop()
    }
  }, [active, guardRef])
  function browse() {
    void run(async () => update({ plans: await listPlans(uid) }))
  }
  function upload(value: PlanBundle, previous?: PlanInfo) {
    void run(async () => show(previous ? await updatePlan(uid, value, previous) : await syncPlan(uid, value)))
  }

  return <PlanSync.Provider value={!who ? null : { identity, busy: busy || !!progress?.saving, bundle,
    engine: active, upload, plans, browse, remove: () => run(async () => {
      if (!progress || progress.draft) throw new Error('Review unsynced edits first.')
      const warning = await removePlan(uid, progress.plan.info)
      update({ active: undefined, plans: undefined, error: warning })
    }) }}>
    {!who ? <details className="plan-history">
      <summary>Sync across devices</summary>
      <p>Sign in to open account plans or sync a saved local plan.</p>
      <SignInButtons />
    </details> : <div className="target-picker">
      <div className="target-tools">
        {active ? <>
          <button type="button" className="button" disabled={busy}
            onClick={() => { if (guardRef.current?.() !== false) update({ active: undefined, error: '' }) }}>Back to local plans</button>
          <span>Account plan · {identity}</span>
        </> : <>
          <button type="button" className="button" disabled={busy} onClick={() => {
            if (plans) update({ plans: undefined, error: '', unreadable: undefined })
            else browse()
          }}>{plans ? 'Hide account plans' : 'Open account plans'}</button>
          <span>{identity}</span>
        </>}
        {busy && <span role="status">Connecting…</span>}
      </div>
      <OfflineAccess key={JSON.stringify([uid, progress?.plan.info.id])} uid={uid} plan={progress?.plan}
        busy={busy || !!progress?.saving || !!progress?.removed} show={show} />
      {!active && <OfflineEdits key={uid} uid={uid} busy={busy} open={id => void run(async () => show(await openPlan(uid, id)))} />}
      {error && <p role="alert">{error}</p>}
      {unreadable && <div className="target-tools">
        {confirming ? <>
          <p>Remove {unreadable.name} and its history from your account? Other devices may retain offline copies. This cannot be undone.</p>
          <button type="button" className="button" onClick={() => update({ confirming: false })}>Cancel</button>
          <button type="button" className="button" onClick={() => void run(async () => {
            const warning = await removePlan(uid, unreadable)
            update({ error: warning, plans: plans?.filter(plan => plan.id !== unreadable.id) })
          })}>Remove account plan</button>
        </> : <button type="button" className="button" onClick={() => update({ confirming: true })}>Delete unopened plan</button>}
      </div>}
      {plans && (plans.length ? plans.map(plan =>
        <button type="button" className="button account-plan" key={plan.id} disabled={busy}
          onClick={() => void run(async () => show(await openPlan(uid, plan.id)), plan)}>
          {plan.name} · {new Date(plan.at).toLocaleString()}
        </button>) : <p>No account plans yet. Save a local plan, then choose Sync across devices.</p>)}
    </div>}
    {active && bundle ? <>
      <div className="target-picker">
        <strong>Current · {bundle.current.name}</strong>
        <strong>Target · {bundle.target.name}</strong>
        {progress.plan.fromDevice && <p className="plan-warning">Offline copy · {new Date(progress.plan.info.at).toLocaleString()}</p>}
        <details className="plan-history" onToggle={event => setDrawings(event.currentTarget.open)}>
          <summary>View diagrams</summary>
          {drawings && <PlanDrawings bundle={bundle} />}
        </details>
      </div>
      <ComparisonResult key={progress.plan.info.id} mine={bundle.current.model} other={bundle.target.model}
        packs={packsOfModel(bundle.current.model)} otherName={bundle.target.name} withDrawing
        evolution={{ openName: bundle.current.name, reverse: false }} />
    </> : children}
  </PlanSync.Provider>
}
