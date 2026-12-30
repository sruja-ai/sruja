import { useCallback, useEffect, useRef, useState } from 'react'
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const starting = useRef(false)
  const [expanded, setExpanded] = useState(false)
  const scope = approval && new URLSearchParams(approval.request).get('scope')
  const read = !scope || scope.split(' ').includes('diagram:read')
  const create = !scope || scope.split(' ').includes('draft:create')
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
  // Stable, because the check starts again when its callback changes.
  const start = useCallback(async (proof: string | null) => {
    if (!approval || !proof || starting.current) return
    starting.current = true
    lock?.(true)
    setBusy(true)
    try {
      window.location.replace(await startTemporarySession(approval, proof, { checkout: read, shipping: read, drafts: create }))
    } catch {
      starting.current = false
      lock?.(false)
      setAsked(false)
      setBusy(false)
      setError('Could not start. Allow browser storage, check your connection and try again.')
    }
  }, [approval, lock, read, create])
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
  const allowed = [read && 'read two sample diagrams', create && 'create up to three private drafts'].filter(Boolean).join(' and ')
  const offer = <>
    {expired && <p role="status">The previous connection expired. You can use this new request now.</p>}
    <p>No account needed. For 15 minutes, the tool can {allowed}.{create && ' Open drafts in this browser and leave out secrets, because the service can read them.'}</p>
    {asked ? <>
      <p role="status">{busy ? 'Connecting…' : 'Checking that you are a person…'}</p>
      <PersonCheck site={site} action="mcp_temporary" onProof={start} askAgain={0} />
      {!busy && <button className="button" onClick={() => setAsked(false)}>Cancel</button>}
    </> : <button className={secondary ? 'button' : 'button button--primary'} onClick={() => { setAsked(true); setExpanded(true); setError('') }}>Allow and try with samples</button>}
    {error && <p role="alert">{error}</p>}
  </>
  return <section>
    {secondary ? <details className="mcp-terms" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}><summary>Use samples instead</summary>{offer}</details>
      : <><h2>Try it with samples</h2>{offer}</>}
  </section>
}
