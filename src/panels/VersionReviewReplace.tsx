import { useEffect, useId, useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'
import { forgetUnclearSend, sendReviewChange } from './discussionSends.ts'
import { DiscussionWriter } from './DiscussionWriter.tsx'
import { useDraftSend } from './useDraftSend.ts'
import { addressesIn, replaceProblem, replaceRefusalWords } from './versionReviewWords.ts'

type Props = { share: string; linkMadeAt: string; version: number; reviewer: string }

/** The button that puts someone else in the place of a reviewer who has not decided, such as one whose address was mistyped, and its form. */
export function VersionReviewReplace({ share, linkMadeAt, version, reviewer }: Props) {
  const place = `${share}:replace-reviewer:${linkMadeAt}:${version}:${reviewer}`
  return (
    <DiscussionWriter place={place} opener="Ask someone else" openerLabel={`Ask someone else instead of ${reviewer}`} sentWords="The reviewer was changed.">
      {/* Someone else may have replaced this reviewer meanwhile. The key keeps an address written for one from being sent for the next. */}
      {(close) => <ReplaceForm key={place} share={share} linkMadeAt={linkMadeAt} version={version} reviewer={reviewer} place={place} onClose={close} />}
    </DiscussionWriter>
  )
}

function ReplaceForm({ share, linkMadeAt, version, reviewer, place, onClose }: Props & { place: string; onClose: (wasSent: boolean) => void }) {
  const id = useId()
  const [address, setAddress] = useState(() => discussionDraft(place))
  const box = useRef<HTMLInputElement>(null)
  const { sending, trouble, setTrouble, start, warning } = useDraftSend<HTMLParagraphElement>(place, replaceRefusalWords, () => onClose(true))
  useEffect(() => box.current?.focus(), [])

  const submit = () => {
    if (sending) return
    const problem = replaceProblem(address, firebaseAuth().current()?.email ?? undefined)
    if (problem !== null) {
      setTrouble(problem)
      box.current?.focus()
      return
    }
    start(address, (text) => sendReviewChange(share, { action: 'replace', linkMadeAt, version, reviewer, by: addressesIn(text)[0]! }))
  }
  return (
    <form className="discussion__write version-review__form" onSubmit={(event) => { event.preventDefault(); submit() }}>
      <label className="field__label" htmlFor={`${id}-address`}>Who should review instead of {reviewer}?</label>
      <input
        ref={box} id={`${id}-address`} className="text-input" type="text" inputMode="email" autoCapitalize="none" autoComplete="off" spellCheck={false} value={address} readOnly={sending}
        aria-describedby={`${id}-help ${id}-trouble`} onChange={(event) => { setAddress(event.target.value); keepDiscussionDraft(place, event.target.value) }}
      />
      <p id={`${id}-help`} className="share__note">One email address, of a person who can open this link.</p>
      <p ref={warning} id={`${id}-trouble`} className="share__note is-warning" role="status">{trouble}</p>
      <div className="discussion__buttons">
        <button type="submit" className="button button--primary" aria-disabled={sending}>{sending ? 'Sending…' : 'Change reviewer'}</button>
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
