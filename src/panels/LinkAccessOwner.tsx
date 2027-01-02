import { PUBLISHER_LIMIT } from '../io/shareProtocol.ts'
import { useCallback, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AccessChangeKind, LinkAccessChange, LinkAccess } from '../io/linkAccess.ts'
import { LinkReaders } from './LinkReaders.tsx'
import { needsReader } from './linkAccessRequest.ts'

const CHANGE_WORDS: Record<AccessChangeKind, string> = {
  invited: 'Invited',
  removed: 'Removed publishing access',
  accepted: 'Accepted an invitation',
  declined: 'Declined an invitation',
  left: 'Left publishing',
  offered: 'Offered ownership',
  withdrawn: 'Withdrew an offer',
  'refused-offer': 'Declined ownership',
  'named-reader': 'Added a reader',
  'removed-reader': 'Removed a reader',
  restricted: 'Limited the link to named people',
  opened: 'Opened the link to the Workspace',
  'took-over': 'Accepted ownership',
}

export function LinkAccessOwner({ owned, busy, change }: {
  owned: NonNullable<LinkAccess['owned']>
  busy: boolean
  change: (asked: LinkAccessChange) => void
}) {
  const inviteId = useId()
  const offerId = useId()
  const invite = useRef<HTMLInputElement>(null)
  const offer = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const publishers = owned.publishers.filter(person => person.email.includes(search.trim().toLowerCase()))
  const [address, setAddress] = useState('')
  const [recipient, setRecipient] = useState('')
  const [confirm, setConfirm] = useState(false)
  const focusKeep = useCallback((button: HTMLButtonElement | null) => { button?.focus() }, [])
  const [lastInvite, setLastInvite] = useState('')
  const inviteValue = owned.publishers.some(({ email }) => email === lastInvite) && lastInvite === address.trim().toLowerCase() ? '' : address

  const addForInvite = needsReader(owned, inviteValue)
  const addForOffer = needsReader(owned, recipient)
  const inviteTeammate = (event: FormEvent) => {
    event.preventDefault()
    if (busy || !inviteValue.trim()) return
    setLastInvite(inviteValue.trim().toLowerCase())
    change({ action: 'invite', email: inviteValue })
  }

  return (
    <>
      <LinkReaders owned={owned} busy={busy} change={change} />
      <details className="link-settings__more">
        <summary>Publishers <span className="share__note">{owned.publishers.length}</span></summary>
        <div className="link-access__group">
          <p className="share__note">{owned.publishers.length} of {PUBLISHER_LIMIT} publisher slots used, including invitations. Accepted publishers can publish updates and request reviews. Only you can change the directory listing, channels, lifetime and access, or stop the link.</p>
          {owned.audience === 'named' && <p className="share__note">Accepted publishers can open the link. Remove both rights to stop someone who is also a reader.</p>}
          {(owned.publishers.length > 8 || search) && (
            <input name="find-publisher" type="search" aria-label="Find a publisher" placeholder="Find a publisher" className="text-input"
              value={search} onChange={event => setSearch(event.target.value)} />
          )}
          {owned.publishers.length > 0 && !publishers.length && <p className="share__note" role="status">No matching publishers.</p>}
          {owned.publishers.length === 0 ? <p className="share__note">You’re the only person who can publish.</p> : (
            <ul className="link-access__list">
              {publishers.map(({ email, accepted }) => (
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
            {addForInvite && <p className="share__note" role="status">They can’t open this link yet. Inviting them to publish also adds them as a reader.</p>}
            <div className="link-access__actions"><button type="submit" className="button" aria-disabled={busy}>{addForInvite ? 'Invite and add as reader' : 'Invite to publish'}</button></div>
          </form>
        </div>
      </details>
      <details className="link-settings__more">
        <summary>Ownership <span className="share__note">{owned.offeredTo && 'Pending'}</span></summary>
        <div className="link-access__group">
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
            {addForOffer && <p className="share__note" role="status">They can’t open this link yet. Offering ownership also adds them as a reader.</p>}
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
                  }}>{addForOffer ? 'Offer and add as reader' : 'Offer ownership'}</button>
                </div>
              </div>
            )}
          </form>
        </div>
      </details>
      {owned.changes.length > 0 && (
        <details className="link-settings__more">
          <summary>Recent access changes</summary>
          <p className="share__note">You can’t take back earlier downloads, copies or messages.</p>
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
