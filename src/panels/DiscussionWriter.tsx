import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { discussionDraft } from './discussionDrafts.ts'

type Props = {
  /** Where the draft of this message is kept. One already begun is open from the start. */
  place: string
  opener: string
  openerLabel?: string
  /** Read out once a message was sent. */
  sentWords: string
  /** The form. It calls `close` when the message was sent or cancelled. */
  children: (close: (wasSent: boolean) => void) => ReactNode
}

/** A button that opens a message form in its place, and takes the focus back when the form closes. */
export function DiscussionWriter({ place, opener, openerLabel, sentWords, children }: Props) {
  const [writing, setWriting] = useState(() => discussionDraft(place) !== '')
  const [closed, setClosed] = useState<'sent' | 'cancelled' | null>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (closed !== null && !writing) button.current?.focus()
  }, [closed, writing])

  const close = (wasSent: boolean) => {
    setWriting(false)
    setClosed(wasSent ? 'sent' : 'cancelled')
  }

  return (
    <div>
      {writing ? children(close) : <button ref={button} type="button" className="button" aria-label={openerLabel} onClick={() => setWriting(true)}>{opener}</button>}
      <p className="visually-hidden" role="status">{closed === 'sent' && !writing ? sentWords : ''}</p>
    </div>
  )
}
