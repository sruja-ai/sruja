import { useEffect, useId, useState } from 'react'
import { useDiagrams } from '../state/diagrams.ts'
import type { Origin } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { DiscussionMessageBox } from './DiscussionMessageBox.tsx'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { askPlaces, questionAnchor } from './discussionPlaces.ts'
import type { AskPlace } from './discussionPlaces.ts'
import { sendDiscussionChange } from './discussionSends.ts'
import { DiscussionWriter } from './DiscussionWriter.tsx'

type Props = { origin: Origin; linkMadeAt: string; onSent: () => void }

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

function Question({ origin: { share, version }, linkMadeAt, place, onSent, onCancel }: Props & { place: string; onCancel: () => void }) {
  const group = useId()
  const [places, setPlaces] = useState<AskPlace[] | string | null>(null)
  const [flow, setFlow] = useState('')
  const [step, setStep] = useState('')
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
  const placeChosen = places[chosen]!
  const anchor = questionAnchor(placeChosen, flow, step)
  const model = placeChosen.scenarios
  const flows = model ? flowsOf(model) : []
  const active = flows.find((one) => one.id === flow)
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
      {model && (
        <label className="field">
          <span className="field__label">Scenario in version {version}</span>
          <select name="scenario" className="text-input" value={flow} onChange={(event) => { setFlow(event.target.value); setStep('') }}>
            <option value="">Choose a scenario</option>
            {flows.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </select>
        </label>
      )}
      {model && !active && <p className="share__note" role="status">Choose a scenario before sending your question.</p>}
      {model && active && (
        <label className="field">
          <span className="field__label">Step</span>
          <select name="step" className="text-input" value={step} onChange={(event) => setStep(event.target.value)}>
            <option value="">Whole scenario</option>
            {stepsOf(model, active).map((one, index) => <option key={one.id} value={one.id}>{index + 1}. {one.caption || one.type}</option>)}
          </select>
        </label>
      )}
      <DiscussionMessageBox
        needsTarget={!anchor}
        label="Your question"
        place={place}
        sendLabel="Send question"
        send={async (text) => {
          if (!anchor) return null
          const reply = await sendDiscussionChange(share, { action: 'start', linkMadeAt: begunFor ?? linkMadeAt, version, anchor, text })
          if (reply?.ok === false && reply.status === 409) setBegunFor(null)
          return reply
        }}
        onSent={onSent}
        onCancel={onCancel}
      />
    </div>
  )
}
