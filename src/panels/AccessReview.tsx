import { useEffect, useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { scanAccess, type ReviewedLink } from '../io/scanAccess.ts'
import type { MyShare } from '../io/share.ts'

function assignment({ roles }: ReviewedLink) {
  if (!roles) return 'Could not check access'
  return [
    roles.reader === 'bound' ? 'Reader with linked account' : roles.reader === 'unbound' ? 'Named reader without a linked account' : '',
    roles.publisher === 'accepted' ? 'Publisher' : roles.publisher === 'invited' ? 'Publisher invitation pending' : '',
    roles.offered ? 'Ownership offered' : '',
  ].filter(Boolean).join(' · ')
}

export function AccessReview({ uid, settings }: { uid: string; settings: (link: MyShare) => void }) {
  const [email, setEmail] = useState('')
  const [rows, setRows] = useState<ReviewedLink[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const generation = useRef(0)
  useEffect(() => () => { generation.current++ }, [])

  function reset() {
    generation.current++
    setRows(null)
    setStatus('')
    setBusy(false)
  }
  async function check() {
    reset()
    const run = generation.current
    const current = () => run === generation.current && firebaseAuth().current()?.uid === uid
    setBusy(true)
    setStatus('Looking up your team links…')
    try {
      const token = await firebaseAuth().idToken()
      const result = token && current() ? await scanAccess(email.trim(), token, current, (n, total) => {
        setStatus(`Checked ${n} of ${total} team links`)
      }) : null
      if (!current()) return
      setRows(result)
      setStatus(result ? '' : 'Could not load your team links. Check your sign-in and try again.')
    } catch {
      if (current()) setStatus('Could not finish the review. Try again.')
    } finally {
      if (current()) setBusy(false)
    }
  }

  const matched = ({ roles }: ReviewedLink) => Boolean(roles && (roles.reader || roles.publisher || roles.offered))
  const named = rows?.filter(matched) ?? []
  const workspace = rows?.filter(row => row.roles?.audience === 'workspace' && !matched(row)) ?? []
  const other = rows?.filter(row => row.roles?.audience === 'named' && !matched(row)) ?? []
  const unknown = rows?.filter(row => !row.roles) ?? []
  return (
    <section className="access-review" aria-label="Teammate access">
      <p className="share__note">Check the team links you own. The address stays in this browser. Scanning changes no permissions.</p>
      <form onSubmit={event => { event.preventDefault(); if (!busy && email.trim()) void check() }}>
        <label className="field">Teammate email
          <input id="access-review-email" type="email" required autoComplete="off" value={email} onChange={event => { reset(); setEmail(event.target.value) }} />
        </label>
        <button type="submit" className="button" disabled={busy || !email.trim()}>{rows ? 'Scan again' : 'Check access'}</button>
        {busy && <button type="button" className="text-button" onClick={reset}>Cancel scan</button>}
      </form>
      <p className="share__note" role="status">{status || (rows && (rows.length
        ? `${rows.length} team links · ${named.length} with this address · ${workspace.length} other Workspace-wide · ${other.length} named-only without a match · ${unknown.length} unavailable`
        : 'You own no active team links.'))}</p>
      {rows && rows.length > 0 && <>
        {unknown.length > 0 && <p className="share__note is-warning">Review incomplete. Recheck unavailable links before signing off.</p>}
        <p className="share__note">Workspace-wide links may still allow access without a named role. An invitation alone does not grant access. Check account identity in Link settings and scan again after changes.</p>
        <ul className="share__list">
          {[...named, ...unknown, ...workspace].map(row => (
            <li className="share__row" key={row.link.id}>
              <button type="button" className="text-button" onClick={() => settings(row.link)}>Review {row.link.title || row.link.id}</button>
              {assignment(row) && <span>{assignment(row)}</span>}
              {row.roles && <span className="share__badge">{row.roles.audience === 'workspace' ? 'Workspace-wide' : 'Named only'}</span>}
            </li>
          ))}
        </ul>
        {other.length > 0 && <details>
          <summary>Named-only links without a match ({other.length})</summary>
          <ul className="share__list">
            {other.map(({ link }) => <li key={link.id}><button type="button" className="text-button" onClick={() => settings(link)}>Review {link.title || link.id}</button></li>)}
          </ul>
        </details>}
      </>}
    </section>
  )
}
