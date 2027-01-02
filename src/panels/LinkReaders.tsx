import { Building2, LockKeyhole } from 'lucide-react'
import { useCallback, useId, useRef, useState } from 'react'
import { READER_LIMIT } from '../io/shareProtocol.ts'
import { needsReader } from './linkAccessRequest.ts'
import { ReaderBatch } from './ReaderBatch.tsx'
import { useGithubSignIn } from './useGithubSignIn.ts'
import type { LinkAccessChange, LinkAccess, ReaderRole } from '../io/linkAccess.ts'

export function LinkReaders({ owned, busy, change }: {
  owned: NonNullable<LinkAccess['owned']>
  busy: boolean
  change: (asked: LinkAccessChange) => void
}) {
  const readerId = useId()
  const hasGithub = useGithubSignIn(owned.personalTeam === true)
  const input = useRef<HTMLInputElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const focusCancel = useCallback((button: HTMLButtonElement | null) => { button?.focus() }, [])
  const [confirm, setConfirm] = useState(false)
  const [address, setAddress] = useState('')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<ReaderRole | 'publisher'>('viewer')
  const [submitted, setSubmitted] = useState<{ email: string; role: ReaderRole | 'publisher' } | null>(null)
  const named = owned.audience === 'named'
  const { readers } = owned
  const hasExternal = readers.some(one => one.external)
  const filtered = readers.filter(reader => reader.email.includes(search.trim().toLowerCase()))
  const email = address.trim().toLowerCase()
  const known = readers.some((reader) => reader.email === email)
  const publisher = owned.publishers.find(person => person.email === email)
  const publishing = role === 'publisher'
  const external = readers.some(reader => reader.email === email && reader.external)
  const blocked = publishing ? external || publisher?.accepted === true : known
  const addsReader = publishing && needsReader(owned, email)
  // Reset elevated access for the next person only after the service confirms the new entry.
  const added = submitted && (submitted.role === 'publisher'
    ? owned.publishers.some(person => person.email === submitted.email)
    : readers.some(reader => reader.email === submitted.email && reader.role === submitted.role))
  if (added && email === submitted.email) {
    setAddress('')
    setRole('viewer')
  }
  const roleHint = () => {
    if (added) return submitted.role === 'publisher' ? 'Publisher invited. Send them the link to accept.' : submitted.role === 'viewer' ? 'Viewer added. Send them the link.' : 'Commenter added. Send them the link.'
    if (!publishing && known) return 'Change this person’s role in the list below.'
    if (role === 'viewer') return 'Viewers can read the diagram and discussion. Only assigned reviewers can decide on a version.'
    if (role === 'commenter') return 'Commenters can also ask questions and reply in Team discussion when enabled.'
    if (external) return 'External readers can’t publish.'
    if (publisher?.accepted) return 'This person is already a publisher.'
    if (addsReader) return 'Inviting this person also gives them Viewer access immediately. They can publish updates after accepting.'
    return 'Publishers can publish updates and request reviews after accepting the invitation.'
  }
  const cancel = () => {
    toggle.current?.focus()
    setConfirm(false)
  }

  return (
    <>
      <div className="link-settings__audience">
        <span className="link-settings__icon" aria-hidden="true">{named ? <LockKeyhole size={18} /> : <Building2 size={18} />}</span>
        <div>
          <h4 className="link-access__heading">{named ? 'Restricted' : 'Workspace'}</h4>
          <p className="share__note" role="status">
            {named ? 'Only you, accepted publishers and named readers can open this link.' : 'Everyone in your Workspace can open this link.'}
          </p>
        </div>
        {hasExternal && <p className="share__note">Remove external readers before opening this link to your Workspace.</p>}
        {!owned.personalTeam && !hasExternal && <div className="link-access__actions">
          <button type="button" className="button" data-access-next ref={toggle} aria-disabled={busy || confirm} onClick={() => {
            if (busy || confirm) return
            if (named) setConfirm(true)
            else change({ action: 'set-audience', audience: 'named' })
          }}>
            {named ? 'Open to Workspace…' : 'Limit to named people'}
          </button>
        </div>}
      </div>
      {!owned.personalTeam && confirm && named && (
        <div className="link-access__group">
          <p className="share__note" role="status">
            Everyone in your Workspace will be able to open this link and see earlier versions. Your reader list stays saved. Channels will resume on the next publish.
          </p>
          <div className="link-access__actions">
            <button type="button" className="button" ref={focusCancel} onClick={cancel}>Keep restricted</button>
            <button type="button" className="button button--danger" aria-disabled={busy} onClick={() => {
              if (busy) return
              cancel()
              change({ action: 'set-audience', audience: 'workspace' })
            }}>Open to Workspace</button>
          </div>
        </div>
      )}
      <h4 className="link-access__heading link-access__divider">Add people</h4>
      <form className="link-settings__add" onSubmit={(event) => {
        event.preventDefault()
        if (busy || !email || blocked) return
        setSubmitted(publishing && publisher ? null : { email, role })
        change(publishing ? { action: 'invite', email } : { action: 'grant-role', email, role })
      }}>
        <label className="field" htmlFor={readerId}>
          <span className="field__label">{publishing ? 'Teammate’s email' : owned.personalTeam ? hasGithub ? 'Email address the person signs in with' : 'Google account email' : 'Workspace email'}</span>
          <input id={readerId} data-access-next ref={input} type="email" className="text-input" required maxLength={255} value={address} onChange={(event) => {
            setAddress(event.target.value)
            setSubmitted(null)
          }} />
        </label>
        <label className="field">
          <span className="field__label">Role</span>
          <select name="new-role" className="text-input" value={role} disabled={busy} onChange={event => {
            setSubmitted(null)
            const next = event.target.value
            setRole(next === 'publisher' || next === 'commenter' ? next : 'viewer')
          }}>
            <option value="viewer">Viewer</option>
            <option value="commenter">Commenter</option>
            <option value="publisher">Publisher</option>
          </select>
        </label>
        <button type="submit" className="button" aria-disabled={busy || blocked}>
          {publishing ? publisher ? 'Renew invite' : 'Invite to publish' : role === 'viewer' ? 'Add viewer' : 'Add commenter'}
        </button>
        <p className="share__note" role="status">{roleHint()}</p>
      </form>
      <div className="link-access__row link-access__divider">
        <h4 className="link-access__heading">Named readers</h4>
        <span className="share__note">{readers.length} of {READER_LIMIT} readers</span>
      </div>
      {!named && <p className="share__note">Workspace members can comment by default. Removing a Viewer here restores that access. Restrict the link to limit who can open it.</p>}
      <ReaderBatch personal={owned.personalTeam} hasGithub={hasGithub} readers={readers} busy={busy} change={change} />
      {(readers.length > 8 || search) && (
        <input name="find-reader" type="search" aria-label="Find a reader" placeholder="Find a reader" className="text-input"
          value={search} onChange={event => setSearch(event.target.value)} />
      )}
      {readers.length > 0 && !filtered.length && <p className="share__note" role="status">No matching readers.</p>}
      {readers.length > 0 && (
        <ul className="link-access__list">
          {filtered.map((reader) => {
            const same = readers.filter((one) => one.email === reader.email)
            const position = same.indexOf(reader)
            const duplicate = same.length > 1
            const publisher = owned.publishers.find(person => person.email === reader.email)
            return (
              <li key={`${reader.email}-${position}`} className="link-access__row">
                <span className="link-access__person">{reader.email} {reader.external && "· External "}<span className="share__note">· {reader.bound ? 'Account linked' : 'Account not linked yet'}</span></span>
                {duplicate || reader.external || publisher?.accepted ? (
                  <span className="share__note">{publisher?.accepted && 'Publisher + '}{reader.external || reader.role === 'viewer' ? 'Viewer' : 'Commenter'}</span>
                ) : (
                  <select name="reader-role" className="text-input link-settings__role" aria-label={`Role for ${reader.email}`} disabled={busy}
                    value={reader.role ?? 'commenter'} onChange={event => {
                      const next = event.target.value
                      setSubmitted(null)
                      if (next === 'publisher') {
                        setAddress(reader.email)
                        setRole('publisher')
                        input.current?.focus()
                      } else if (next === 'viewer' || next === 'commenter') {
                        change({ action: 'set-role', role: next, email: reader.email })
                      }
                    }}>
                    <option value="viewer">Viewer</option>
                    <option value="commenter">Commenter</option>
                    {!publisher && <option value="publisher">Invite to publish…</option>}
                  </select>
                )}
                {position === 0 && (
                  <button type="button" className="button" data-remove-reader aria-label={`Remove ${duplicate ? 'both readers' : 'reader'} ${reader.email}`} aria-disabled={busy} onClick={(event) => {
                    if (busy) return
                    const buttons = event.currentTarget.closest('ul')?.querySelectorAll<HTMLButtonElement>('button[data-remove-reader]')
                    const at = Array.from(buttons ?? []).indexOf(event.currentTarget)
                    const next = buttons?.[at + 1] ?? buttons?.[at - 1] ?? input.current
                    next?.focus()
                    change({ action: 'remove-reader', email: reader.email })
                  }}>Remove{duplicate && ' both'}</button>
                )}
                {duplicate && position === 0 && <span className="share__note">Removing this address removes both readers.</span>}
              </li>
            )
          })}
        </ul>
      )}
      {named && readers.length > 0 && <p className="share__note">Removing a reader keeps any review assignment. If they lose access, replace them in Version review.</p>}
    </>
  )
}
