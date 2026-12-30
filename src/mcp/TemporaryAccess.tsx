import { useEffect, useState } from 'react'
import { OptionRow } from './OptionRow.tsx'
import { askShareService } from '../io/share.ts'
import { PersonCheck } from '../panels/PersonCheck.tsx'
import { activeTemporarySession, startTemporarySession, stopTemporarySession, temporaryStatus } from './temporary.ts'
import type { Approval } from './request.ts'

export function TemporaryAccess({ approval, lock, secondary = false }: { secondary?: boolean; approval: Approval | null; lock?: (busy: boolean) => void }) {
  const [session, setSession] = useState(activeTemporarySession)
  const [phase, setPhase] = useState<'checking' | 'pending' | 'connected' | 'unknown'>('checking')
  const [retry, setRetry] = useState(0)
  const [expired, setExpired] = useState(false)
  const [site, setSite] = useState('')
  const [asked, setAsked] = useState(false)
  const [proof, setProof] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [checkout, setCheckout] = useState(false)
  const [shipping, setShipping] = useState(false)
  const [drafts, setDrafts] = useState(false)
  const scope = approval && new URLSearchParams(approval.request).get('scope')
  const read = !scope || scope.split(' ').includes('diagram:read')
  const create = !scope || scope.split(' ').includes('draft:create')
  const selected = (read && (checkout || shipping)) || (create && drafts)
  useEffect(() => {
    const sync = () => {
      const next = activeTemporarySession()
      if (next?.key === session?.key) return
      setPhase('checking')
      setExpired(false)
      setSession(next)
    }
    const timer = session && window.setTimeout(sync, Math.max(1, session.until - Date.now() + 1))
    window.addEventListener('storage', sync)
    return () => {
      if (timer) window.clearTimeout(timer)
      window.removeEventListener('storage', sync)
    }
  }, [session])
  useEffect(() => {
    if (!session) return
    let live = true
    let timer: number | undefined
    const delays = [2000, 8000, 51000]
    const check = async () => {
      try {
        const status = await temporaryStatus(session.key)
        if (!live) return
        if (status === 'expired') {
          setExpired(true)
          setSession(activeTemporarySession())
          return
        }
        setPhase(status)
        // Only retry during the short code exchange. No background polling of active sessions.
        const delay = delays.shift()
        if (status === 'pending' && delay) timer = window.setTimeout(check, delay)
      } catch {
        if (live) setPhase('unknown')
      }
    }
    void check()
    return () => { live = false; window.clearTimeout(timer) }
  }, [session, retry])
  useEffect(() => {
    if (approval && !session) void askShareService().then(result => {
      if (result.ok && result.value.turnstile) setSite(result.value.turnstile)
    }).catch(() => setSite(''))
  }, [approval, session])
  const stop = async () => {
    setBusy(true)
    try {
      await stopTemporarySession(session?.key)
      setSession(activeTemporarySession())
      setExpired(false)
      setError('')
    } catch { setError('Could not end the session. Try again.') }
    finally { setBusy(false) }
  }
  const start = async () => {
    if (!approval || !proof || busy || !selected) return
    lock?.(true)
    setBusy(true)
    try {
      window.location.replace(await startTemporarySession(approval, proof, { checkout: read && checkout, shipping: read && shipping, drafts: create && drafts }))
    } catch {
      lock?.(false)
      setProof(null)
      setAsked(false)
      setBusy(false)
      setError('Could not start. Allow browser storage, check your connection and try again.')
    }
  }
  if (session) return <section>
    <h2>{phase === 'connected' ? 'Temporary session active until ' + new Date(session.until).toLocaleTimeString() : 'Temporary session'}</h2>
    <p role="status">{phase === 'checking' ? 'Checking the connection…'
      : phase === 'pending' ? 'Waiting for the tool to finish signing in. If localhost refused the connection, restart login in your tool and use the new tab.'
      : phase === 'unknown' ? 'Could not check whether your tool connected.'
      : 'Your tool connected. Open draft links in this browser profile.'}</p>
    {phase === 'unknown' && <button className="button" onClick={() => setRetry(retry + 1)}>Check again</button>}
    {approval && <p>To use this new request, end the previous session first.</p>}
    <p>Save any drafts before ending this session. Ending it disables those links.</p>
    <button className="button" disabled={busy} onClick={() => void stop()}>End session</button>
    {error && <p role="alert">{error}</p>}
  </section>
  if (!approval) return expired ? <p role="status">The previous session expired or the tool never finished connecting. Start login again in your tool.</p> : null
  if (!site) return null
  const choices = <>
    {expired && <p role="status">The previous connection expired. You can use this new request now.</p>}
    <p>Try Sruja for 15 minutes without an account. No team access or publishing.</p>
    <fieldset className="mcp-options" disabled={busy}>
      <legend>Allow this tool to</legend>
      {read && <>
        <OptionRow name="temporary-checkout" title="Read Checkout sample" checked={checkout} onChange={e => setCheckout(e.target.checked)}>Orders writes to Store</OptionRow>
        <OptionRow name="temporary-shipping" title="Read Shipping sample" checked={shipping} onChange={e => setShipping(e.target.checked)}>Dispatch writes to Shipments</OptionRow>
      </>}
      {create && <OptionRow name="temporary-drafts" title="Create up to three private drafts" checked={drafts} onChange={e => setDrafts(e.target.checked)}>
        {read && (checkout || shipping) ? 'New drawings and changes to a copy of ' + (checkout ? 'Checkout' : 'Shipping') : 'New drawings to open in this browser'}
      </OptionRow>}
    </fieldset>
    {read && checkout && shipping && <p>Checkout is primary. The tool can search both samples.</p>}
    {read && create && drafts && !checkout && !shipping && <p role="status">No diagram is selected. The tool can create new drafts but cannot read an existing diagram or propose changes to it.</p>}
    {create && drafts && <p>Open previews in this browser profile. The service can read drafts. Use sample data and leave out secrets.</p>}
    {!asked ? <>
      <button className="button button--primary" disabled={!selected} onClick={() => { setAsked(true); setError('') }}>Verify with Cloudflare</button>
      {!selected && <p className="mcp-hint">Choose at least one to continue.</p>}
    </> : <>
      <PersonCheck site={site} action="mcp_temporary" onProof={setProof} askAgain={0} />
      <button className="button button--primary" disabled={busy || !proof || !selected} onClick={() => void start()}>Start a temporary session</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </>
  return <section>
    {secondary ? <details className="mcp-terms" open={asked || undefined}><summary>Try with sample diagrams instead</summary>{choices}</details>
      : <><h2>Try with sample diagrams</h2>{choices}</>}
  </section>
}
