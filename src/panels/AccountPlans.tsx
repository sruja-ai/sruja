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

export function AccountPlans({ children }: { children: ReactNode }) {
  if (!sharingOn() || !firebaseAuth().available) return children
  return <Connected>{children}</Connected>
}

function Connected({ children }: { children: ReactNode }) {
  const { account } = useAccount()
  const who = signedInAs(account)
  if (!who) return <>
    <details className="plan-history">
      <summary>Sync across devices</summary>
      <p>Sign in to open account plans or sync a saved local plan.</p>
      <SignInButtons />
    </details>
    {children}
  </>
  return <Shelf key={who.uid} uid={who.uid} identity={who.email ?? 'your account'}>{children}</Shelf>
}

function Shelf({ uid, identity, children }: { uid: string; identity: string; children: ReactNode }) {
  const [plans, setPlans] = useState<PlanInfo[]>()
  const [active, setActive] = useState<Active>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    if (busy) return false
    setBusy(true)
    setError('')
    try {
      await action()
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sync this plan.')
      return false
    } finally {
      setBusy(false)
    }
  }
  async function show(plan: AccountPlan) {
    const packs = await otherPacksOf(plan.bundle.current.model)
    await otherPacksOf(plan.bundle.target.model)
    setActive({ ...plan, packs })
    setPlans(undefined)
  }
  const bundle = active?.bundle
  function browse() {
    void run(async () => setPlans(await listPlans(uid)))
  }
  function upload(value: PlanBundle, previous?: PlanInfo) {
    void run(async () => show(previous ? await updatePlan(uid, value, previous) : await syncPlan(uid, value)))
  }

  return <PlanSync.Provider value={{ identity, busy, bundle, upload, plans, browse, persist: items => run(async () => {
    if (!active || !bundle) throw new Error('Reopen this account plan.')
    if (!items) {
      await removePlan(uid, active.info)
      setActive(undefined)
      setPlans(undefined)
      return
    }
    const latest = bundle.history[0]!
    const entry = { ...latest, id: crypto.randomUUID(), at: Date.now(), items }
    const saved = await syncPlan(uid, { ...bundle, history: [entry, ...bundle.history] }, active.info)
    setActive({ ...saved, packs: active.packs })
  }) }}>
    <div className="target-picker">
      <div className="target-tools">
        {active ? <>
          <button type="button" className="button" disabled={busy} onClick={() => {
            setActive(undefined)
            setError('')
          }}>Back to local plans</button>
          <span>Account plan · {identity}</span>
        </> : <>
          <button type="button" className="button" disabled={busy} onClick={() => {
            if (plans) setPlans(undefined)
            else browse()
          }}>{plans ? 'Hide account plans' : 'Open account plans'}</button>
          <span>{identity}</span>
        </>}
        {busy && <span role="status">Connecting…</span>}
      </div>
      {error && <p role="alert">{error}</p>}
      {plans && (plans.length ? plans.map(plan =>
        <button type="button" className="button account-plan" key={plan.id} disabled={busy}
          onClick={() => void run(async () => show(await openPlan(uid, plan.id)))}>
          {plan.name} · {new Date(plan.at).toLocaleString()}
        </button>) : <p>No account plans yet. Save a local plan, then choose Sync across devices.</p>)}
    </div>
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
