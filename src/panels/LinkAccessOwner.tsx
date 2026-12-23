import { useCallback, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AccessChangeKind, AccessRequest, LinkAccess } from '../io/linkAccess.ts'

const CHANGE_WORDS: Record<AccessChangeKind, string> = {
  invited: 'Invited',
  removed: 'Removed access',
  accepted: 'Accepted an invitation',
  declined: 'Declined an invitation',
  left: 'Left publishing',
  offered: 'Offered ownership',
  withdrawn: 'Withdrew an offer',
  'refused-offer': 'Declined ownership',
  'took-over': 'Accepted ownership',
  'named-reader': 'Added a reader',
  'removed-reader': 'Removed a reader',
  restricted: 'Limited the link to named readers',
  opened: 'Opened the link to the Workspace',
}

export function LinkAccessOwner({ owned, busy, change }: {
  owned: NonNullable<LinkAccess['owned']>
  busy: boolean
  change: (asked: AccessRequest) => void
}) {
  const inviteId = useId()
  const offerId = useId()
  const invite = useRef<HTMLInputElement>(null)
  const offer = useRef<HTMLInputElement>(null)
  const [address, setAddress] = useState('')
  const [recipient, setRecipient] = useState('')
  const [confirm, setConfirm] = useState(false)
  const focusKeep = useCallback((button: HTMLButtonElement | null) => { button?.focus() }, [])
  const [lastInvite, setLastInvite] = useState('')
  const inviteValue = owned.publishers.some(({ email }) => email === lastInvite) && lastInvite === address.trim().toLowerCase() ? '' : address

  const inviteTeammate = (event: FormEvent) => {
    event.preventDefault()
    if (busy || !inviteValue.trim()) return
    setLastInvite(inviteValue.trim().toLowerCase())
    change({ action: 'invite', email: inviteValue })
  }

  return (
    <>
      <p className="share__note">Publishers can only publish updates. Only you can change the directory listing, channels, lifetime and access, or stop the link.</p>
      <h4 className="link-access__heading">Publishers</h4>
      {owned.publishers.length === 0 ? <p className="share__note">You’re the only person who can publish.</p> : (
        <ul className="link-access__list">
          {owned.publishers.map(({ email, accepted }) => (
            <li key={email} className="link-access__row">
              <span className="link-access__person">{email} <span className="share__note">· {accepted ? 'Accepted' : 'Invited'}</span></span>
              <button type="button" className="button" aria-label={`Remove ${email}`} aria-disabled={busy} onClick={(event) => {
                if (busy) return
                const row = event.currentTarget.closest('li')
                const next = row?.nextElementSibling ?? row?.previousElementSibling
                const focus = next?.querySelector('button') ?? invite.current
                focus?.focus()
                if (lastInvite === email && inviteValue === '') setAddress('')
                change({ action: 'remove', email })
              }}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <form className="link-access__group" onSubmit={inviteTeammate}>
        <label className="field" htmlFor={inviteId}>
          <span className="field__label">Teammate’s email</span>
          <input ref={invite} id={inviteId} data-access-next type="email" className="text-input" required maxLength={255} value={inviteValue} onChange={(event) => setAddress(event.target.value)} />
        </label>
        <div className="link-access__actions"><button type="submit" className="button" aria-disabled={busy}>Invite to publish</button></div>
      </form>
      <h4 className="link-access__heading">Ownership</h4>
      {owned.offeredTo && (
        <div className="link-access__row">
          <span className="link-access__person">Offered to {owned.offeredTo}</span>
          <button type="button" className="button" aria-disabled={busy} onClick={() => { if (!busy) { offer.current?.focus(); change({ action: 'withdraw' }) } }}>
            Withdraw offer
          </button>
        </div>
      )}
      <form className="link-access__group" onSubmit={(event) => { event.preventDefault(); if (!busy && !confirm && recipient.trim()) setConfirm(true) }}>
        <label className="field" htmlFor={offerId}>
          <span className="field__label">New owner’s email</span>
          <input ref={offer} id={offerId} type="email" className="text-input" required maxLength={255} value={recipient} readOnly={confirm} onChange={(event) => setRecipient(event.target.value)} />
        </label>
        <div className="link-access__actions"><button type="submit" className="button" aria-disabled={busy || confirm}>Offer ownership…</button></div>
        {confirm && (
          <div className="link-access__group">
            <p className="share__note" role="status">
              Offer ownership to {recipient}? If they accept, you’ll lose the right to publish, manage access, listing, channels and lifetime, or stop the link. You can still open it.
            </p>
            <div className="link-access__actions">
              <button type="button" className="button" ref={focusKeep} onClick={() => { offer.current?.focus(); setConfirm(false) }}>Keep ownership</button>
              <button type="button" className="button button--danger" aria-disabled={busy} onClick={() => {
                if (busy) return
                offer.current?.focus()
                setConfirm(false)
                change({ action: 'offer', email: recipient })
              }}>Offer ownership</button>
            </div>
          </div>
        )}
      </form>
      {owned.changes.length > 0 && (
        <details>
          <summary>Recent access changes</summary>
          <ul className="link-access__list link-access__history">
            {owned.changes.map(({ at, by, kind, who }, index) => (
              <li key={`${at}-${index}`}>
                {CHANGE_WORDS[kind]}{who ? ` · ${who}` : ''} · {by} · <time dateTime={at}>{new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}
