import { useEffect, useRef, useState } from 'react'
import type { Refusal } from '../io/shareRequest.ts'
import { runningSend, sendDraft, unclearSend } from './discussionSends.ts'
import type { SendReply } from './discussionSends.ts'

/**
 * Sends the draft kept at `place`, and says why it was not taken. A send that a form closed since then began is still
 * waited for here, so the same draft cannot be sent twice. The element given `warning` is scrolled into view with the
 * reason: on a phone the form can fill the dialog, with its warning below the part on show.
 */
export function useDraftSend<E extends HTMLElement>(place: string, wordsFor: (reason: Refusal, status?: number) => string, onSent: () => void) {
  const warning = useRef<E>(null)
  const [running, setRunning] = useState(() => runningSend(place))
  const [trouble, setTrouble] = useState<string | null>(() => {
    const unclear = unclearSend(place)
    return unclear === null ? null : wordsFor(unclear)
  })

  useEffect(() => {
    if (running === null) return
    let isOpen = true
    void running.then((reply) => {
      if (!isOpen) return
      setRunning(null)
      if (reply?.ok) onSent()
      else setTrouble(reply === null ? 'Sign in again to send this.' : wordsFor(reply.reason, reply.status))
    })
    return () => { isOpen = false }
  }, [running, onSent, wordsFor])
  useEffect(() => {
    if (trouble !== null) warning.current?.scrollIntoView({ block: 'center' })
  }, [trouble])

  const start = (draft: string, send: (text: string) => Promise<SendReply>) => {
    setTrouble(null)
    setRunning(sendDraft(place, draft, send))
  }
  return { sending: running !== null, trouble, setTrouble, start, warning }
}
