import { useEffect, useId, useRef, useState } from 'react'
import { shareRefusalReason } from '../io/shareRequest.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'
import { forgetUnclearSend, runningSend, sendDraft, unclearSend } from './discussionSends.ts'
import type { SendReply } from './discussionSends.ts'
import { fitsMessage, sendRefusalWords } from './discussionWords.ts'

type Props = {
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
export function DiscussionMessageBox({ label, place, sendLabel, send, onSent, onCancel }: Props) {
  const id = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(() => discussionDraft(place))
  const warning = useRef<HTMLParagraphElement>(null)
  // Also the send a form closed since then began, so the same text cannot be sent twice.
  const [running, setRunning] = useState(() => runningSend(place))
  const sending = running !== null
  const [trouble, setTrouble] = useState<string | null>(() => {
    const unclear = unclearSend(place)
    return unclear === null ? null : sendRefusalWords(unclear)
  })

  useEffect(() => box.current?.focus(), [])
  useEffect(() => {
    if (running === null) return
    let isOpen = true
    void running.then((reply) => {
      if (!isOpen) return
      setRunning(null)
      if (reply?.ok) onSent()
      else setTrouble(reply === null ? 'Sign in again to send this.' : sendRefusalWords(reply.reason, reply.status))
    })
    return () => { isOpen = false }
  }, [running, onSent])
  // On a phone the form can fill the dialog, with its warning below the part on show.
  useEffect(() => {
    if (trouble !== null) warning.current?.scrollIntoView({ block: 'center' })
  }, [trouble])

  const write = (next: string) => {
    setText(next)
    keepDiscussionDraft(place, next)
  }
  const submit = () => {
    if (sending) return
    if (!fitsMessage(text)) {
      setTrouble(shareRefusalReason('feedback-message', 'open'))
      box.current?.focus()
      return
    }
    setTrouble(null)
    setRunning(sendDraft(place, text, send))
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
        <button type="submit" className="button button--primary" aria-disabled={sending}>{sending ? 'Sending…' : sendLabel}</button>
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
