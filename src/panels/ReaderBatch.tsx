import { firebaseAuth } from '../io/firebaseAuth.ts'
import { READER_LIMIT } from '../io/shareProtocol.ts'
import { useId, useRef, useState } from 'react'
import type { LinkAccessChange } from '../io/linkAccess.ts'
import { previewReaders } from './readerPreview.ts'

export function ReaderBatch({ readers, busy, change, personal, hasGithub = false, draft, refused = false }: {
  /** In Share, show the form inline with the addresses entered before link creation. */
  draft?: string
  /** True when the last access request was refused, so unconfirmed text is kept instead of cleared as added. */
  refused?: boolean
  personal?: boolean
  /** Whether readers can also sign in with GitHub. */
  hasGithub?: boolean
  readers: readonly { email: string }[]
  busy: boolean
  change: (asked: LinkAccessChange) => void
}) {
  const id = useId()
  const textarea = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(draft ?? '')
  const [submitted, setSubmitted] = useState(false)
  const [addedCount, setAddedCount] = useState(0)
  const account = firebaseAuth().current()
  const { emails, invalid, skipped, overflow } = previewReaders(text, readers, account?.email, personal ? null : account?.hd)
  if (submitted && !busy && refused) {
    setSubmitted(false)
    setAddedCount(0)
  } else if (submitted && text && !emails.length && !busy) {
    setText('')
  }
  const confirmedAdded = submitted && !text && addedCount > 0
  const ready = emails.length > 0 && !invalid.length && !overflow
  const inline = draft !== undefined
  const form = (
    <div className="link-access__group">
      {inline && <h4 className="link-access__heading link-access__divider">Add members as readers</h4>}
      <label className="field" htmlFor={id}>
        <span className="field__label">{personal ? hasGithub ? 'Email addresses the readers sign in with' : 'Google account emails' : 'Workspace emails'}</span>
        <textarea ref={textarea} className="text-input share__members" rows={inline ? 3 : 4} id={id} maxLength={32_000} value={text} readOnly={busy}
          placeholder="One address per line or separated by commas" onChange={event => {
            setSubmitted(false)
            setAddedCount(0)
            setText(event.target.value)
          }} />
      </label>
      <p className="share__note">{personal ? hasGithub ? 'Use the verified address each person signs in with, on Google or GitHub.' : 'Use verified Google account addresses.' : 'Use teammates’ addresses in your Workspace.'} Omit your own. Each person gets Viewer access, including earlier versions. No email is sent.</p>
      <p className="share__note" role="status">
        {confirmedAdded
          ? `Added ${addedCount} ${addedCount === 1 ? 'viewer' : 'viewers'}. No email was sent — send them the link yourself.`
          : invalid.length
            ? 'Check these addresses · ' + invalid.join(', ')
            : overflow
              ? 'Only ' + Math.max(0, READER_LIMIT - readers.length) + ' spaces left. Remove some addresses.'
              : emails.length + ' new · ' + skipped + ' already listed or repeated'}
      </p>
      {ready && (
        <div className="link-access__group">
          <p className="share__note">Confirm who will gain access (including earlier versions). No email is sent:</p>
          <ul className="link-access__list" aria-label="New viewers">
            {emails.map(email => <li key={email}>{email}</li>)}
          </ul>
        </div>
      )}
      <div className="link-access__actions">
        <button className={inline && ready ? 'button button--primary' : 'button'} type="button" disabled={busy || !ready} onClick={() => {
          if (!ready || busy) return
          setAddedCount(emails.length)
          setSubmitted(true)
          change({ action: 'add-viewers', emails })
        }}>Add {emails.length} {emails.length === 1 ? 'viewer' : 'viewers'}</button>
        <button className="button" type="button" disabled={busy || !text} onClick={() => {
          setSubmitted(false)
          setAddedCount(0)
          setText('')
          textarea.current?.focus()
        }}>Clear list</button>
      </div>
    </div>
  )
  return inline ? <div className="link-access__batch">{form}</div> : (
    <details className="link-access__batch">
      <summary>Add multiple viewers</summary>
      {form}
    </details>
  )
}
