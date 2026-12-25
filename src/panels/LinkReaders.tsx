import { useCallback, useId, useRef, useState } from 'react'
import type { LinkAccessChange, LinkAccess } from '../io/linkAccess.ts'

export function LinkReaders({ owned, busy, change }: {
  owned: NonNullable<LinkAccess['owned']>
  busy: boolean
  change: (asked: LinkAccessChange) => void
}) {
  const readerId = useId()
  const input = useRef<HTMLInputElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const focusCancel = useCallback((button: HTMLButtonElement | null) => { button?.focus() }, [])
  const [confirm, setConfirm] = useState(false)
  const [address, setAddress] = useState('')
  const [submitted, setSubmitted] = useState('')
  const named = owned.audience === 'named'
  const { readers } = owned
  const email = address.trim().toLowerCase()
  const known = readers.some((reader) => reader.email === email)
  const clear = known && submitted === email
  const cancel = () => {
    toggle.current?.focus()
    setConfirm(false)
  }

  return (
    <>
      <h4 className="link-access__heading">Who can open it</h4>
      <p className="share__note" role="status">
        {named ? 'Only you, accepted publishers and named readers can open this link.' : 'Everyone in your Workspace can open this link.'}
        {!owned.personalTeam && ' Changing this keeps the reader list.'}
      </p>
      {!owned.personalTeam && <div className="link-access__actions">
        <button type="button" className="button" data-access-next ref={toggle} aria-disabled={busy || confirm} onClick={() => {
          if (busy || confirm) return
          if (named) setConfirm(true)
          else change({ action: 'set-audience', audience: 'named' })
        }}>
          {named ? 'Open to Workspace…' : 'Limit to named people'}
        </button>
      </div>}
      {!owned.personalTeam && confirm && named && (
        <div className="link-access__group">
          <p className="share__note" role="status">
            Everyone in your Workspace will be able to open this link and see earlier versions. Channels will resume on the next publish.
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
      <h4 className="link-access__heading">Named readers</h4>
      {!named && <p className="share__note">This list limits access only when you choose named people.</p>}
      {readers.length === 0 ? <p className="share__note">No readers named yet.</p> : (
        <ul className="link-access__list">
          {readers.map((reader) => {
            const same = readers.filter((one) => one.email === reader.email)
            const position = same.indexOf(reader)
            const duplicate = same.length > 1
            return (
              <li key={`${reader.email}-${position}`} className="link-access__row">
                <span className="link-access__person">{reader.email} <span className="share__note">· {reader.bound ? 'Opened' : 'Not opened yet'}</span></span>
                {position === 0 && (
                  <button type="button" className="button" aria-label={`Remove ${duplicate ? 'both readers' : 'reader'} ${reader.email}`} aria-disabled={busy} onClick={(event) => {
                    if (busy) return
                    const buttons = event.currentTarget.closest('ul')?.querySelectorAll('button')
                    const at = Array.from(buttons ?? []).indexOf(event.currentTarget)
                    const next = buttons?.[at + 1] ?? buttons?.[at - 1] ?? input.current
                    next?.focus()
                    if (clear) setAddress('')
                    change({ action: 'remove-reader', email: reader.email })
                  }}>Remove{duplicate && ' both'}</button>
                )}
                {duplicate && position === 0 && <span className="share__note">Removing this address removes both readers.</span>}
              </li>
            )
          })}
        </ul>
      )}
      <form className="link-access__group" onSubmit={(event) => {
        event.preventDefault()
        if (busy || !email || known) return
        setSubmitted(email)
        change({ action: 'add-reader', email })
      }}>
        <label className="field" htmlFor={readerId}>
          <span className="field__label">{owned.personalTeam ? 'Reader’s Google account email' : 'Reader’s Workspace email'}</span>
          <input id={readerId} ref={input} type="email" className="text-input" required maxLength={255} value={clear ? '' : address} onChange={(event) => {
            setAddress(event.target.value)
            setSubmitted('')
          }} />
        </label>
        {known && !clear && <p className="share__note" role="status">This address is already on the list.</p>}
        <div className="link-access__actions"><button type="submit" className="button" aria-disabled={busy || known}>Add reader</button></div>
      </form>
    </>
  )
}
