import { ReviewDelivery } from './ReviewDelivery.tsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import { disconnectSlack, fetchSlackConnection, notifyReviewerInSlack, startSlackConnect, attachSlackWorkspace } from '../io/linkSlack.ts'
import type { SlackConnection } from '../io/linkSlack.ts'
import type { ReviewerView } from '../io/linkReview.ts'
import { onSlackConnection } from '../io/slackConnectionChange.ts'
import { withToken } from '../io/withToken.ts'
import { tellSendSettled } from './discussionSends.ts'
import { followForAccount, type Followed } from './followForAccount.ts'
import { useFollowing } from './useFollowing.ts'
import { openSlackWindow, slackConnectionState, slackConnectionWords, slackNoticeWords, slackNotifiedWords, slackRefusalReason } from './versionReviewSlack.ts'
import { SlackSend } from './SlackSend.tsx'
import './version-review-slack.css'

type Props = {
  share: string
  linkMadeAt: string
  version: number
  reviewers: ReviewerView[]
  /** Whether the person signed in owns the link: only the owner connects or disconnects the workspace. */
  owner: boolean
}

type Notice = { tone: 'info' | 'warning'; text: string }

const SIGNED_OUT = 'Sign in again to use Slack from this review.'

/**
 * The private Slack notification of one version review: the workspace the link is connected to, and a button beside each reviewer
 * still to decide. Nothing is sent but on the sender's press, for a reviewer the review names, and every answer says what became
 * of it. The copy fallback above stays whatever happens here.
 */
export function VersionReviewSlack({ share, linkMadeAt, version, reviewers, owner }: Props) {
  const follow = useCallback(
    (tell: (state: Followed<SlackConnection>) => void) => followForAccount((token) => fetchSlackConnection(share, token), tell),
    [share],
  )
  const connection = useFollowing(follow, { status: 'loading', heard: null, refusal: null })
  const [busy, setBusy] = useState<'connect' | 'disconnect' | string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  // Wait for the popup only while the owner is connecting this link.
  const [check, setCheck] = useState(false)
  const mounted = useRef(true)

  const { refresh, heard } = connection
  if (check && heard?.connected) setCheck(false)
  useEffect(() => {
    if (check) return onSlackConnection(share, refresh)
  }, [check, share, refresh])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const say = (tone: Notice['tone'], text: string) => {
    if (mounted.current) setNotice({ tone, text })
  }

  const notify = async (reviewer: string, preview: boolean, animated: boolean) => {
    // `aria-disabled` and not `disabled`, so the focus stays while an answer is waited for: a press still arrives, here and in connect and
    // disconnect below, and is turned away.
    if (busy !== null) return
    setBusy(reviewer)
    setNotice(null)
    const reply = await withToken((token) => notifyReviewerInSlack(share, { linkMadeAt, version, reviewer, ...(preview ? { preview: true, ...(animated ? { animated: true as const } : {}) } : {}) }, token))
    if (!mounted.current) return
    setBusy(null)
    if (reply === null) return say('warning', SIGNED_OUT)
    say(reply.ok ? (reply.value.state === 'uncertain' ? 'warning' : 'info') : 'warning', reply.ok ? slackNoticeWords(reply.value, reviewer) : slackRefusalReason(reply.reason, reviewer))
    // The review's own answer says who was told, so the sheet asks for it again.
    tellSendSettled()
  }

  const connect = async () => {
    if (busy !== null) return
    setBusy('connect')
    setCheck(false)
    setNotice(null)
    if (heard && !heard.connected && heard.available) {
      const reply = await withToken((token) => attachSlackWorkspace(share, token))
      if (!mounted.current) return
      setBusy(null)
      if (reply === null) return say('warning', SIGNED_OUT)
      if (!reply.ok) say('warning', reply.reason === 'slack-owner'
        ? 'Use the same work email in Slack and Sruja. Only full members can connect this link.'
        : 'Could not connect this link. Check the workspace and try again.')
      refresh()
      return
    }
    // The window opens inside the press, before the service has named the page, or the browser blocks it.
    const popup = openSlackWindow()
    if (popup === 'blocked') {
      setBusy(null)
      return say('warning', 'Your browser blocked the Slack window. Allow pop-ups for Sruja and try again. Nothing was changed.')
    }
    const reply = await withToken((token) => startSlackConnect(share, token))
    // The card is gone, as when the sheet closed: nothing here will send the window on to Slack, so it must not stay blank.
    if (!mounted.current) {
      popup.close()
      return
    }
    setBusy(null)
    if (reply === null || !reply.ok) {
      popup.close()
      return say('warning', reply === null ? SIGNED_OUT : slackRefusalReason(reply.reason, ''))
    }
    if (popup.goTo(reply.value.url) === 'invalid') {
      popup.close()
      return say('warning', 'Could not open Slack. Nothing was changed.')
    }
    setCheck(true)
  }

  const disconnect = async () => {
    if (busy !== null) return
    setBusy('disconnect')
    setCheck(false)
    setNotice(null)
    const reply = await withToken((token) => disconnectSlack(share, token))
    if (!mounted.current) return
    setBusy(null)
    if (reply === null) return say('warning', SIGNED_OUT)
    say(reply.ok ? 'info' : 'warning', reply.ok ? 'Slack is disconnected from this link. Messages already sent, or already handed to Slack, stand; no new notices will be sent.' : slackRefusalReason(reply.reason, ''))
    connection.refresh()
    tellSendSettled()
  }

  const state = slackConnectionState(connection)
  const chat = reviewers.some(one => one.chatAvailable)
  if (state.kind === 'hidden') return chat ? <ReviewDelivery {...{ share, linkMadeAt, version, reviewers }} slack={false} /> : null
  const connected = state.kind === 'ready' && state.connection.connected
  const revoked = state.kind === 'ready' && !state.connection.connected && state.connection.revoked === true
  const undecided = reviewers.filter((one) => one.decision === null)
  return (
    <div className="version-review-slack" aria-label={`Slack notification for version ${version}`}>
      <p className="version-review-handoff__heading">Private Slack notification</p>
      {state.kind === 'ready' && <p className="share__note">{slackConnectionWords(state.connection, owner)}</p>}
      {chat && <ReviewDelivery {...{ share, linkMadeAt, version, reviewers }} slack={connected} previews={state.kind === 'ready' && state.connection.connected && state.connection.previews} />}
      {!chat && state.kind === 'ready' && connected && reviewers.length > 0 && (
        <>
          <ul className="version-review-slack__reviewers" aria-label={`Reviewers of version ${version} to tell`}>
            {undecided.map((one) => (
              <li key={one.by} className="version-review-slack__reviewer">
                <span className="comments__author">{one.by}</span>
                {one.canOpen === false
                  ? <span className="discussion__place">Can no longer open this link</span>
                  : one.notified
                    ? <span className="discussion__place">{slackNotifiedWords(one.notified)}</span>
                    : (
                      <SlackSend key={JSON.stringify([share, linkMadeAt, version, one.by])} reviewer={one.by} channels="Slack"
                        previews={state.connection.connected && !!state.connection.previews} busy={busy} send={(preview, animated) => void notify(one.by, preview, animated)} />
                    )}
              </li>
            ))}
          </ul>
          {reviewers.length > 0 && undecided.length === 0 && <p className="share__note">Everyone asked has decided, so there is nobody left to tell.</p>}
        </>
      )}
      {owner && state.kind === 'ready' && !state.connection.connected && state.connection.requestsFiles &&
        <p className="share__note">Connecting requests Slack file upload permission (files:write). Each preview is optional.</p>}
      <div className="discussion__buttons version-review-slack__actions">
        {state.kind === 'ready' && !connected && owner && (
          <button type="button" className="button" aria-disabled={busy !== null} onClick={() => void connect()}>
            {busy === 'connect' ? 'Connecting…' : !state.connection.connected && state.connection.available ? 'Use workspace' : 'Connect Slack'}
          </button>
        )}
        {check && !connected && (
          <button type="button" className="button" onClick={() => { setCheck(false); setNotice(null); connection.refresh() }}>
            Check again
          </button>
        )}
        {state.kind === 'ready' && (connected || revoked) && owner && (
          <button type="button" className="button" aria-disabled={busy !== null} onClick={() => void disconnect()}>
            {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect Slack'}
          </button>
        )}
      </div>
      <p className={notice?.tone === 'warning' ? 'share__note is-warning' : 'share__note'} role="status">
        {check && !connected ? 'Finish in the Slack window and return here. If the workspace does not appear, choose Check again.' : notice?.text}
      </p>
    </div>
  )
}
