import { PUBLISHER_LIMIT } from '../io/shareProtocol.ts'
import { useCallback, useId, useRef, useState } from 'react'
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
  const offerId = useId()
  const offer = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const publishers = owned.publishers.filter(person => person.email.includes(search.trim().toLowerCase()))
  const [recipient, setRecipient] = useState('')
  const [confirm, setConfirm] = useState(false)
  const focusKeep = useCallback((button: HTMLButtonElement | null) => { button?.focus() }, [])

  const addForOffer = needsReader(owned, recipient)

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
                  <button type="button" className="button" aria-label={`${accepted ? 'Remove publisher' : 'Cancel invite for'} ${email}`} aria-disabled={busy} onClick={(event) => {
                    if (busy) return
                    const row = event.currentTarget.closest('li')
                    const next = row?.nextElementSibling ?? row?.previousElementSibling
                    const focus = next?.querySelector('button') ?? row?.closest('details')?.querySelector('summary')
                    focus?.focus()
                    change({ action: 'remove', email })
                  }}>{accepted ? 'Remove publisher' : 'Cancel invite'}</button>
                </li>
              ))}
            </ul>
          )}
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
                  Offer ownership to {recipient}? If they accept, you’ll lose the right to publish, manage access, listing, channels and lifetime, or stop the link. You’ll keep Viewer access.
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
          <p className="share__note">You can’t take back earlier downloads, copies or messages. Up to 150 access changes are kept. Times are in UTC.</p>
          <ul className="link-access__list link-access__history">
            {owned.changes.map(({ at, by, kind, who, fromRole, role }, index) => (
              <li key={`${at}-${index}`}>
                {role ? `${fromRole ? fromRole + ' → ' : 'Granted '}${role}` : CHANGE_WORDS[kind]}{who ? ` · ${who}` : ''} · {by} · <time dateTime={at}>{new Date(at).toISOString()}</time>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}
