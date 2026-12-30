import { useEffect, useState } from 'react'
import { askShareService } from '../io/share.ts'
import { PersonCheck } from '../panels/PersonCheck.tsx'
import { activeTemporarySession, startTemporarySession, stopTemporarySession } from './temporary.ts'
import type { Approval } from './request.ts'

export function TemporaryAccess({ approval, lock }: { approval: Approval | null; lock: (busy: boolean) => void }) {
  const [session, setSession] = useState(activeTemporarySession)
  const [site, setSite] = useState('')
  const [asked, setAsked] = useState(false)
  const [proof, setProof] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const scope = approval && new URLSearchParams(approval.request).get('scope')
  useEffect(() => {
    const sync = () => setSession(activeTemporarySession())
    const timer = session && window.setTimeout(sync, Math.max(1, session.until - Date.now() + 1))
    window.addEventListener('storage', sync)
    return () => {
      if (timer) window.clearTimeout(timer)
      window.removeEventListener('storage', sync)
    }
  }, [session])
  useEffect(() => {
    if (approval && !session) void askShareService().then(result => {
      if (result.ok && result.value.turnstile) setSite(result.value.turnstile)
    }).catch(() => setSite(''))
  }, [approval, session])
  const stop = async () => {
    setBusy(true)
    try {
      await stopTemporarySession()
      setSession(null)
      setError('')
    } catch { setError('Could not end the session. Try again.') }
    finally { setBusy(false) }
  }
  const start = async () => {
    if (!approval || !proof || busy) return
    lock(true)
    setBusy(true)
    try {
      window.location.replace(await startTemporarySession(approval, proof))
    } catch {
      lock(false)
      setProof(null)
      setAsked(false)
      setBusy(false)
      setError('Could not start. Allow browser storage, check your connection and try again.')
    }
  }
  if (session) return <section>
    <h2>Temporary session active until {new Date(session.until).toLocaleTimeString()}</h2>
    <p>Open your draft links in this browser. Keep a copy before ending the session. Ending it disables those links.</p>
    <button className="button" disabled={busy} onClick={() => void stop()}>End session</button>
    {error && <p role="alert">{error}</p>}
  </section>
  if (!site || !approval || (scope && !scope.split(' ').includes('draft:create'))) return null
  return <section>
    <h2>Temporary session</h2>
    <p>Allow this tool to create three drafts in 15 minutes. No account needed. This browser profile holds the key to open previews. The Sruja service can read the drafts. No team access or publishing. Use sample data and leave out secrets.</p>
    {!asked ? <button className="button" onClick={() => { setAsked(true); setError('') }}>Verify with Cloudflare</button> : <>
      <PersonCheck site={site} action="mcp_temporary" onProof={setProof} askAgain={0} />
      <button className="button button--primary" disabled={busy || !proof} onClick={() => void start()}>Start a temporary session</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>
}
