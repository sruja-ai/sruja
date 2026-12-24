import { useEffect, useId, useState } from 'react'
import { sendLinkFeedback } from '../io/teamFeedback.ts'
import { withToken } from '../io/withToken.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { Origin } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { DiscussionMessageBox } from './DiscussionMessageBox.tsx'
import { askPlaces } from './discussionPlaces.ts'
import type { AskPlace } from './discussionPlaces.ts'
import { DiscussionWriter } from './DiscussionWriter.tsx'

type Props = { origin: Origin; linkMadeAt: string; onAnswer: () => void; onSent: () => void }

/** The button that starts a thread about the version the reader has open, and the form it opens. */
export function DiscussionAsk(props: Props) {
  // A link made again under the same id can have other readers, so a draft for the one before is not offered to them.
  const place = `${props.origin.share}:new:${props.linkMadeAt}`
  return (
    <DiscussionWriter place={place} opener="Ask a question" sentWords="Question sent.">
      {(close) => <Question {...props} place={place} onSent={() => { props.onSent(); close(true) }} onCancel={() => close(false)} />}
    </DiscussionWriter>
  )
}

function Question({ origin: { share, version }, linkMadeAt, place, onAnswer, onSent, onCancel }: Props & { place: string; onCancel: () => void }) {
  const group = useId()
  const [places, setPlaces] = useState<AskPlace[] | string | null>(null)
  const [chosen, setChosen] = useState(0)
  // The link the question was begun for. A later one with the same id can have other readers, so the service refuses it
  // once, the person is told, and only what they send after that goes to the link as it is now.
  const [begunFor, setBegunFor] = useState<string | null>(linkMadeAt)

  useEffect(() => {
    let isOpen = true
    void askPlaces(share, version, useDiagrams.getState().id, useUi.getState().selected).then((found) => {
      if (isOpen) setPlaces(found)
    })
    return () => { isOpen = false }
  }, [share, version])

  if (places === null) return <p className="share__note" tabIndex={-1} ref={(note) => note?.focus()}>Reading version {version}…</p>
  if (typeof places === 'string') {
    return (
      <div className="discussion__write">
        <p className="share__note is-warning" role="alert">{places}</p>
        <button type="button" className="button discussion__open" autoFocus onClick={onCancel}>Close</button>
      </div>
    )
  }
  return (
    <div className="discussion__ask">
      <div className="field" role="radiogroup" aria-labelledby={group}>
        <span id={group} className="field__label">What is it about, in version {version}?</span>
        {places.map(({ label }, at) => (
          <label key={at} className="share__option">
            <input type="radio" name={group} checked={at === chosen} onChange={() => setChosen(at)} />
            {label}
          </label>
        ))}
      </div>
      <DiscussionMessageBox
        label="Your question"
        place={place}
        sendLabel="Send question"
        send={async (text) => {
          const reply = await withToken((token) => sendLinkFeedback(share, { action: 'start', linkMadeAt: begunFor ?? linkMadeAt, version, anchor: places[chosen]!.anchor, text }, token))
          if (reply?.ok === false && reply.status === 409) setBegunFor(null)
          return reply
        }}
        onAnswer={onAnswer}
        onSent={onSent}
        onCancel={onCancel}
      />
    </div>
  )
}
