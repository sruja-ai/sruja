import { useState, type ReactNode } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { listPlans, openPlan, removePlan, syncPlan, updatePlan, type AccountPlan, type PlanInfo } from '../io/accountPlans.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import { otherPacksOf } from '../packs/appRegistry.ts'
import { signedInAs, useAccount } from '../state/account.ts'
import { ComparisonResult } from './ComparisonResult.tsx'
import { SignInButtons } from './SignInButtons.tsx'
import { PlanSync } from './planSync.ts'

type Active = AccountPlan & { packs: Awaited<ReturnType<typeof otherPacksOf>> }
type View = {
  session: { uid: string }
  plans?: PlanInfo[]
  active?: Active
  busy?: boolean
  error?: string
  unreadable?: PlanInfo
  confirming?: boolean
}

export function AccountPlans({ children }: { children: ReactNode }) {
  if (!sharingOn() || !firebaseAuth().available) return children
  return <Connected>{children}</Connected>
}

function Connected({ children }: { children: ReactNode }) {
  const { account } = useAccount()
  const who = signedInAs(account)
  const uid = who?.uid ?? ''
  const identity = who?.email ?? 'your account'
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
    const packs = await otherPacksOf(plan.bundle.current.model)
    await otherPacksOf(plan.bundle.target.model)
    update({ active: { ...plan, packs }, plans: undefined })
  }
  const bundle = active?.bundle
  function browse() {
    void run(async () => update({ plans: await listPlans(uid) }))
  }
  function upload(value: PlanBundle, previous?: PlanInfo) {
    void run(async () => show(previous ? await updatePlan(uid, value, previous) : await syncPlan(uid, value)))
  }

  return <PlanSync.Provider value={!who ? null : { identity, busy, bundle, upload, plans, browse, persist: items => run(async () => {
    if (!active || !bundle) throw new Error('Reopen this account plan.')
    if (!items) {
      await removePlan(uid, active.info)
      update({ active: undefined, plans: undefined })
      return
    }
    const latest = bundle.history[0]!
    const entry = { ...latest, id: crypto.randomUUID(), at: Date.now(), items }
    const saved = await syncPlan(uid, { ...bundle, history: [entry, ...bundle.history] }, active.info)
    update({ active: { ...saved, packs: active.packs } })
  }) }}>
    {!who ? <details className="plan-history">
      <summary>Sync across devices</summary>
      <p>Sign in to open account plans or sync a saved local plan.</p>
      <SignInButtons />
    </details> : <div className="target-picker">
      <div className="target-tools">
        {active ? <>
          <button type="button" className="button" disabled={busy}
            onClick={() => update({ active: undefined, error: '' })}>Back to local plans</button>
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
      {error && <p role="alert">{error}</p>}
      {unreadable && <div className="target-tools">
        {confirming ? <>
          <p>Remove {unreadable.name} and its history from all devices? This cannot be undone.</p>
          <button type="button" className="button" onClick={() => update({ confirming: false })}>Cancel</button>
          <button type="button" className="button" onClick={() => void run(async () => {
            await removePlan(uid, unreadable)
            update({ plans: plans?.filter(plan => plan.id !== unreadable.id) })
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
        <p>Reopen for updates from other devices. Local diagrams stay separate.</p>
      </div>
      <ComparisonResult key={active.info.id} mine={bundle.current.model} other={bundle.target.model}
        packs={active.packs} otherName={bundle.target.name} withDrawing
        evolution={{ openName: bundle.current.name, reverse: false }} />
    </> : children}
  </PlanSync.Provider>
}
