import { useEffect, useState } from 'react'
import type { AccountPlan, PlanInfo } from '../io/accountPlans.ts'
import { cachedPlan, cachedPlans, forgetCachedPlan, keepPlan } from '../io/offlinePlans.ts'
import { progressScope } from '../io/progressJournal.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { prepareOffline } from '../offline/register.ts'

type Props = { uid: string; plan?: AccountPlan; busy: boolean; show: (plan: AccountPlan) => Promise<void> }

export function OfflineAccess({ uid, plan, busy, show }: Props) {
  const scope = progressScope(uid)
  const [copies, setCopies] = useState<PlanInfo[]>([])
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const current = copies.find(copy => copy.id === plan?.info.id)
  useEffect(() => {
    let generation = 0
    const read = () => {
      const stamp = ++generation
      void cachedPlans(scope).then(rows => {
        if (stamp === generation) setCopies(rows)
      }).catch(() => { if (stamp === generation) setProblem('Cannot read offline copies in this browser.') })
    }
    read()
    window.addEventListener('focus', read)
    return () => {
      generation++
      window.removeEventListener('focus', read)
    }
  }, [scope, plan])
  async function run(action: () => Promise<void>) {
    setWorking(true)
    setNotice('')
    setProblem('')
    try {
      await action()
      setCopies(await cachedPlans(scope))
    } catch {
      setProblem('Could not update offline access. Check your connection and browser storage, then try again.')
    } finally {
      setWorking(false)
    }
  }
  function save(value: AccountPlan) {
    void run(async () => {
      const background = await prepareOffline()
      if (firebaseAuth().current()?.uid !== uid || scope !== progressScope(uid)) return
      await keepPlan(scope, value)
      setNotice(background ? 'Available offline. Your browser can schedule background sync.'
        : 'Available offline. Reopen Sruja to sync on this browser.')
    })
  }
  function forget(id: string) {
    void run(async () => {
      await forgetCachedPlan(scope, id)
      setNotice('Removed this offline copy. The account plan and pending edits are unchanged.')
    })
  }
  function open(id: string) {
    void run(async () => {
      const copy = await cachedPlan(scope, id)
      if (!copy || firebaseAuth().current()?.uid !== uid) throw new Error()
      await show({ ...copy, fromDevice: true })
    })
  }
  const disabled = busy || working
  return <>
    {plan ? <details className="plan-history">
      <summary>{current ? 'Available offline' : 'Offline access'}</summary>
      <p>Use a trusted device. Both diagrams, notes and history stay in this browser after sign-out. Anyone with access to browser storage may read them.</p>
      <p>Supported browsers can send pending diagram edits and progress after you close the editor. Otherwise reopen Sruja to sync.</p>
      <div className="target-tools">
        {!plan.fromDevice && current?.version !== plan.info.version && <button type="button" className="button"
          disabled={disabled} onClick={() => save(plan)}>{current ? 'Update offline copy' : 'Make available offline'}</button>}
        {current && <button type="button" className="button" disabled={disabled}
          onClick={() => forget(current.id)}>Remove offline copy</button>}
      </div>
    </details> : copies.length > 0 && <div className="target-picker">
      <strong>Available offline on this device</strong>
      {copies.map(copy => <div className="target-tools" key={copy.id}>
        <button className="button account-plan" type="button" disabled={disabled} onClick={() => open(copy.id)}>
          {copy.name} · {new Date(copy.at).toLocaleString()}
        </button>
        <button className="button" type="button" disabled={disabled} aria-label={'Remove offline copy of ' + copy.name}
          onClick={() => forget(copy.id)}>Remove copy</button>
      </div>)}
    </div>}
    {working && <p role="status">Preparing offline access…</p>}
    {notice && <p role="status">{notice}</p>}
    {problem && <p role="alert">{problem}</p>}
  </>
}
