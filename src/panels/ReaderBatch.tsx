import { firebaseAuth } from '../io/firebaseAuth.ts'
import { READER_LIMIT } from '../io/shareProtocol.ts'
import { useId, useState } from 'react'
import type { LinkAccessChange } from '../io/linkAccess.ts'
import { previewReaders } from './readerPreview.ts'

export function ReaderBatch({ readers, busy, change, personal, hasGithub = false }: {
  personal?: boolean
  /** Whether readers can also sign in with GitHub. */
  hasGithub?: boolean
  readers: readonly { email: string }[]
  busy: boolean
  change: (asked: LinkAccessChange) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const account = firebaseAuth().current()
  const { emails, invalid, skipped, overflow } = previewReaders(text, readers, account?.email, personal ? null : account?.hd)
  if (submitted && !emails.length) {
    setText('')
    setSubmitted(false)
  }
  const ready = emails.length > 0 && !invalid.length && !overflow
  return (
    <details className="link-access__batch">
      <summary>Add multiple readers</summary>
      <div className="link-access__group">
        <label className="field" htmlFor={id}>
          <span className="field__label">{personal ? hasGithub ? 'Email addresses the readers sign in with' : 'Google account emails' : 'Workspace emails'}</span>
          <textarea className="text-input" rows={4} id={id} maxLength={32_000} value={text} readOnly={busy}
            placeholder="One address per line or separated by commas" onChange={event => { setSubmitted(false); setText(event.target.value) }} />
        </label>
        <p className="share__note">{personal ? hasGithub ? 'Use the verified address each person signs in with, on Google or GitHub.' : 'Use verified Google account addresses.' : 'Use teammates’ addresses in your Workspace.'} Omit your own. Adding readers allows access to earlier versions and sends no email.</p>
        <p className="share__note" role="status">
          {invalid.length ? 'Check these addresses · ' + invalid.join(', ') :
            overflow ? 'Only ' + Math.max(0, READER_LIMIT - readers.length) + ' spaces left. Remove some addresses.' :
              emails.length + ' new · ' + skipped + ' already listed or repeated'}
        </p>
        {ready && (
          <ul className="link-access__list" aria-label="New readers">
            {emails.map(email => <li key={email}>{email}</li>)}
          </ul>
        )}
        <div className="link-access__actions">
          <button className="button" type="button" disabled={busy || !ready} onClick={() => {
            if (!ready || busy) return
            setSubmitted(true)
            change({ action: 'add-readers', emails })
          }}>Add {emails.length} {emails.length === 1 ? 'reader' : 'readers'}</button>
          <button className="button" type="button" disabled={busy || !text} onClick={() => setText('')}>Clear list</button>
        </div>
      </div>
    </details>
  )
}
