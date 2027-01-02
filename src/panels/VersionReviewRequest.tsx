import type { LinkAccess } from '../io/linkAccess.ts'
import { fetchLinkAccess } from '../io/teamAccess.ts'
import { followForAccount, type Followed } from './followForAccount.ts'
import { useFollowing } from './useFollowing.ts'
import { VersionReviewSlack } from './VersionReviewSlack.tsx'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { isRecord, isText } from '../model/guards.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'
import { forgetUnclearSend, sendReviewChange } from './discussionSends.ts'
import { DiscussionWriter } from './DiscussionWriter.tsx'
import { useDraftSend } from './useDraftSend.ts'
import { addressesIn, requestProblem, requestRefusalWords } from './versionReviewWords.ts'

type Props = { share: string; linkMadeAt: string; latestVersion: number }
type Request = { people: string; note: string }

/** Reads a kept request. Text that is not one gives an empty form. */
function readRequest(text: string): Request {
  try {
    const kept: unknown = JSON.parse(text)
    if (isRecord(kept) && isText(kept.people) && isText(kept.note)) return { people: kept.people, note: kept.note }
  } catch {
    // Nothing was kept.
  }
  return { people: '', note: '' }
}

/** The button that asks for the review of the latest version, and its form. */
export function VersionReviewRequest({ share, linkMadeAt, latestVersion }: Props) {
  const place = `${share}:ask-review:${linkMadeAt}`
  return (
    <DiscussionWriter place={place} opener={`Ask for a review of version ${latestVersion}`} sentWords="The review was asked for.">
      {(close) => <RequestForm share={share} linkMadeAt={linkMadeAt} latestVersion={latestVersion} place={place} onClose={close} />}
    </DiscussionWriter>
  )
}

function RequestForm({ share, linkMadeAt, latestVersion, place, onClose }: Props & { place: string; onClose: (wasSent: boolean) => void }) {
  const id = useId()
  // The version the form was opened for. One published meanwhile is said, and never takes its place.
  const [version] = useState(latestVersion)
  const [request, setRequest] = useState(() => readRequest(discussionDraft(place)))
  const follow = useCallback(
    (tell: (state: Followed<LinkAccess>) => void) => followForAccount(token => fetchLinkAccess(share, token), tell),
    [share],
  )
  const access = useFollowing(follow, { status: 'loading', heard: null, refusal: null })
  const owned = access.heard?.owned
  const reviewers = addressesIn(request.people)
  const missing = owned?.audience === 'named' && access.heard?.revision
    ? reviewers.filter(email => !owned.readers.some(one => one.email === email) &&
      !owned.publishers.some(one => one.accepted && one.email === email))
    : []
  const self = firebaseAuth().current()
  const external = !owned?.personalTeam && missing.some(email => !email.endsWith('@' + self?.hd))
  const [consent, setConsent] = useState('')
  const scope = JSON.stringify([access.heard?.revision, missing])
  const needsGrant = missing.length > 0 && requestProblem(reviewers, '', self?.email ?? undefined) === null
  const peopleBox = useRef<HTMLTextAreaElement>(null)
  const { sending, trouble, setTrouble, start, warning } = useDraftSend<HTMLParagraphElement>(place, requestRefusalWords, () => onClose(true))
  useEffect(() => peopleBox.current?.focus(), [])

  const write = (part: Partial<Request>) => {
    const next = { ...request, ...part }
    if (part.people !== undefined) setConsent('')
    setRequest(next)
    keepDiscussionDraft(place, next.people === '' && next.note === '' ? '' : JSON.stringify(next))
  }
  const submit = () => {
    if (sending) return
    const note = request.note.trim()
    const problem = requestProblem(reviewers, note, firebaseAuth().current()?.email ?? undefined)
    if (problem !== null) {
      setTrouble(problem)
      peopleBox.current?.focus()
      return
    }
    if (needsGrant && consent !== scope) return
    start(discussionDraft(place), () => sendReviewChange(share, { action: 'request', linkMadeAt, version, reviewers, ...(needsGrant ? { grantRevision: access.heard?.revision } : {}), ...(note === '' ? {} : { note }) }))
  }
  return (
    <form className="discussion__write version-review__form" aria-label={`Ask for a review of version ${version}`} onSubmit={(event) => { event.preventDefault(); submit() }}>
      <label className="field__label" htmlFor={`${id}-people`}>Who should review version {version}?</label>
      <textarea
        ref={peopleBox} id={`${id}-people`} className="text-input text-area" rows={2} value={request.people} readOnly={sending} inputMode="email" autoCapitalize="none" spellCheck={false}
        aria-describedby={`${id}-help ${id}-trouble`} onChange={(event) => write({ people: event.target.value })}
      />
      <p id={`${id}-help`} className="share__note">
        Enter up to 10 emails, separated by commas or spaces. Everyone listed must approve. Leave out yourself and the publisher.
      </p>
      {needsGrant && <label className="review-grant">
        <input name="grant-review-access" type="checkbox" disabled={sending} checked={consent === scope} onChange={event => setConsent(event.target.checked ? scope : '')} />
        <span><strong>{external ? 'Grant access outside your Workspace' : 'Grant reader access'}</strong>
          <span>{missing.join(', ')}</span>
          These readers can see past and future versions, review notes and decisions until removed or the link expires.
          {external && ' External readers must sign in with Google.'}
        </span>
      </label>}
      {owned?.audience === 'workspace' && reviewers.some(email => email.includes('@') && !email.endsWith('@' + self?.hd)) &&
        <p className="share__note is-warning">For external reviewers, choose Limit to named people in Link settings first.</p>}
      <label className="field__label" htmlFor={`${id}-note`}>Note for the reviewers (optional)</label>
      <textarea id={`${id}-note`} className="text-input text-area" rows={2} value={request.note} readOnly={sending} onChange={(event) => write({ note: event.target.value })} />
      <p className="share__note">No email is sent. After saving, copy the review link{import.meta.env.VITE_SLACK_NOTIFY === '1' && ' or notify a reviewer in Slack'}.</p>
      {latestVersion !== version && <p className="share__note is-warning" role="status">Version {latestVersion} has been published since you opened this form. You are asking about version {version}. Cancel to ask about the newer one.</p>}
      <p ref={warning} id={`${id}-trouble`} className="share__note is-warning" role="status">{trouble}</p>
      <div className="discussion__buttons">
        <button type="submit" className="button button--primary" disabled={needsGrant && consent !== scope} aria-disabled={sending || (needsGrant && consent !== scope)}>{sending ? 'Saving…' : needsGrant ? 'Grant access and request review' : 'Ask for the review'}</button>
        <button type="button" className="button" aria-disabled={sending} onClick={() => {
          if (sending) return
          keepDiscussionDraft(place, '')
          forgetUnclearSend(place)
          onClose(false)
        }}>Cancel</button>
      </div>
      {import.meta.env.VITE_SLACK_NOTIFY === '1' && owned && !owned.personalTeam &&
        <VersionReviewSlack share={share} linkMadeAt={linkMadeAt} version={version} reviewers={[]} owner />}
    </form>
  )
}
