import { useEffect, useId, useRef, useState } from 'react'
import type { FeedbackReceipt } from '../io/linkFeedback.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import type { Reply } from '../io/shareRequest.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'
import { fitsMessage, sendRefusalWords } from './discussionWords.ts'

type Props = {
  label: string
  /** Where the draft is kept: the link, and the thread or the new question. */
  place: string
  sendLabel: string
  /** Sends the text as the signed-in account, or returns null when nobody is signed in. */
  send: (text: string) => Promise<Reply<FeedbackReceipt> | null>
  /** Called after every answer of the service, so that the discussion is read again. */
  onAnswer: () => void
  onSent: () => void
  onCancel: () => void
}

/** A message being written. Its text is kept until the service says that it was taken, or the person cancels it. */
export function DiscussionMessageBox({ label, place, sendLabel, send, onAnswer, onSent, onCancel }: Props) {
  const id = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(() => discussionDraft(place))
  const [sending, setSending] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)

  useEffect(() => box.current?.focus(), [])

  const write = (next: string) => {
    setText(next)
    keepDiscussionDraft(place, next)
  }
  const submit = async () => {
    if (sending) return
    if (!fitsMessage(text)) {
      setTrouble(shareRefusalReason('feedback-message', 'open'))
      box.current?.focus()
      return
    }
    setSending(true)
    setTrouble(null)
    const reply = await send(text.trim())
    setSending(false)
    if (reply?.ok) {
      keepDiscussionDraft(place, '')
      onSent()
    } else setTrouble(reply === null ? 'Sign in again to send this.' : sendRefusalWords(reply.reason, reply.status))
    onAnswer()
  }

  return (
    <form
      className="discussion__write"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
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
      <p id={`${id}-trouble`} className="share__note is-warning" role="status">{trouble}</p>
      <div className="discussion__buttons">
        <button type="submit" className="button button--primary" aria-disabled={sending}>{sending ? 'Sending…' : sendLabel}</button>
        <button
          type="button"
          className="button"
          aria-disabled={sending}
          onClick={() => {
            if (sending) return
            keepDiscussionDraft(place, '')
            onCancel()
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
