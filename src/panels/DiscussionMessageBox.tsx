import { useEffect, useId, useRef, useState } from 'react'
import { shareRefusalReason } from '../io/shareRequest.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'
import { forgetUnclearSend } from './discussionSends.ts'
import type { SendReply } from './discussionSends.ts'
import { fitsMessage, sendRefusalWords } from './discussionWords.ts'
import { useDraftSend } from './useDraftSend.ts'

type Props = {
  needsTarget?: boolean
  label: string
  /** Where the draft is kept: the link, and the thread or the new question. */
  place: string
  sendLabel: string
  /** Sends the text as the signed-in account, or returns null when nobody is signed in. */
  send: (text: string) => Promise<SendReply>
  onSent: () => void
  onCancel: () => void
}

/** A message being written. Its text is kept until the service says that it was taken, or the person cancels it. */
export function DiscussionMessageBox({ needsTarget, label, place, sendLabel, send, onSent, onCancel }: Props) {
  const id = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(() => discussionDraft(place))
  const { sending, trouble, setTrouble, start, warning } = useDraftSend<HTMLParagraphElement>(place, sendRefusalWords, onSent)

  useEffect(() => box.current?.focus(), [])

  const write = (next: string) => {
    setText(next)
    keepDiscussionDraft(place, next)
  }
  const submit = () => {
    if (sending || needsTarget) return
    if (!fitsMessage(text)) {
      setTrouble(shareRefusalReason('feedback-message', 'open'))
      box.current?.focus()
      return
    }
    start(text, send)
  }

  return (
    <form
      className="discussion__write"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label className="field__label" htmlFor={id}>{label}</label>
      <textarea
        ref={box}
        id={id}
        className="text-input text-area"
        rows={3}
        value={text}
        readOnly={sending}
        aria-describedby={`${id}-trouble`}
        onChange={(event) => write(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit()
        }}
      />
      <p ref={warning} id={`${id}-trouble`} className="share__note is-warning" role="status">{trouble}</p>
      <div className="discussion__buttons">
        <button type="submit" disabled={needsTarget} className="button button--primary" aria-disabled={sending || !!needsTarget}>{sending ? 'Sending…' : sendLabel}</button>
        <button
          type="button"
          className="button"
          aria-disabled={sending}
          onClick={() => {
            if (sending) return
            keepDiscussionDraft(place, '')
            forgetUnclearSend(place)
            onCancel()
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
