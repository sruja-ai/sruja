import { useId, useRef, useState } from 'react'
import type { ReviewOutcome } from '../io/linkReview.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'
import { forgetUnclearSend, sendReviewChange } from './discussionSends.ts'
import { DiscussionWriter } from './DiscussionWriter.tsx'
import { useDraftSend } from './useDraftSend.ts'
import { decisionProblem, decisionRefusalWords } from './versionReviewWords.ts'

type Props = { share: string; linkMadeAt: string; version: number; hasDecided: boolean }

/** The button that opens the decision on one version, and its form. A decision names the version, so it never counts for a newer one. */
export function VersionReviewDecision({ share, linkMadeAt, version, hasDecided }: Props) {
  // A reason written for one version, or for an earlier link with the same id, is not offered for another.
  const place = `${share}:decide:${linkMadeAt}:${version}`
  return (
    <DiscussionWriter place={place} opener={hasDecided ? 'Change your decision' : `Decide on version ${version}`} openerLabel={hasDecided ? `Change your decision on version ${version}` : undefined} sentWords="Your decision was recorded.">
      {(close) => <DecisionForm share={share} linkMadeAt={linkMadeAt} version={version} place={place} onClose={close} />}
    </DiscussionWriter>
  )
}

function DecisionForm({ share, linkMadeAt, version, place, onClose }: Omit<Props, 'hasDecided'> & { place: string; onClose: (wasSent: boolean) => void }) {
  const id = useId()
  const [outcome, setOutcome] = useState<ReviewOutcome | null>(null)
  const [reason, setReason] = useState(() => discussionDraft(place))
  const reasonBox = useRef<HTMLTextAreaElement>(null)
  const firstChoice = useRef<HTMLInputElement>(null)
  const { sending, trouble, setTrouble, start, warning } = useDraftSend<HTMLParagraphElement>(place, decisionRefusalWords, () => onClose(true))

  const submit = () => {
    if (sending) return
    const problem = decisionProblem(outcome, reason)
    if (problem !== null || outcome === null) {
      setTrouble(problem)
      if (outcome === null) firstChoice.current?.focus()
      else reasonBox.current?.focus()
      return
    }
    start(reason, (text) => sendReviewChange(share, { action: outcome, linkMadeAt, version, reason: text }))
  }
  const choice = (value: ReviewOutcome, label: string) => (
    <label className="share__option">
      <input ref={value === 'approve' ? firstChoice : undefined} autoFocus={value === 'approve'} type="radio" name={id} checked={outcome === value} disabled={sending} onChange={() => setOutcome(value)} />
      {label}
    </label>
  )
  return (
    <form className="discussion__write version-review__form" onSubmit={(event) => { event.preventDefault(); submit() }}>
      <div className="field" role="radiogroup" aria-labelledby={`${id}-question`}>
        <span id={`${id}-question`} className="field__label">Your decision on version {version}</span>
        {choice('approve', 'Approve this version')}
        {choice('changes', 'Ask for changes')}
      </div>
      <label className="field__label" htmlFor={`${id}-reason`}>{outcome === 'changes' ? 'What needs to change?' : 'Reason (optional when you approve)'}</label>
      <textarea
        ref={reasonBox} id={`${id}-reason`} className="text-input text-area" rows={3} value={reason} readOnly={sending} aria-describedby={`${id}-trouble`}
        onChange={(event) => { setReason(event.target.value); keepDiscussionDraft(place, event.target.value) }}
      />
      <p className="share__note">Everyone who can open this link sees your decision, your address and the reason.</p>
      <p ref={warning} id={`${id}-trouble`} className="share__note is-warning" role="status">{trouble}</p>
      <div className="discussion__buttons">
        <button type="submit" className="button button--primary" aria-disabled={sending}>{sending ? 'Sending…' : 'Send decision'}</button>
        <button type="button" className="button" aria-disabled={sending} onClick={() => {
          if (sending) return
          keepDiscussionDraft(place, '')
          forgetUnclearSend(place)
          onClose(false)
        }}>Cancel</button>
      </div>
    </form>
  )
}
