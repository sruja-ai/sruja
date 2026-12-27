import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReviewerView } from '../io/linkReview.ts'
import {
  disconnectTeams,
  fetchTeamsConnection,
  notifyReviewerInTeams,
  startTeamsBind,
  startTeamsConnect,
  unbindTeamsAccount,
  type TeamsConnection,
} from '../io/linkTeams.ts'
import { withToken } from '../io/withToken.ts'
import { tellSendSettled } from './discussionSends.ts'
import { followForAccount, type Followed } from './followForAccount.ts'
import { useFollowing } from './useFollowing.ts'
import {
  isTeamsTenantId,
  openTeamsAuthWindow,
  teamsConnectionState,
  teamsConnectionWords,
  teamsNoticeWords,
  teamsNotifiedWords,
  teamsRefusalReason,
} from './versionReviewTeams.ts'
import './version-review-teams.css'

type Props = {
  share: string
  linkMadeAt: string
  version: number
  reviewers: ReviewerView[]
  owner: boolean
  canNotify: boolean
}

type Notice = { tone: 'info' | 'warning'; text: string }

const SIGNED_OUT = 'Sign in again to use Microsoft Teams from this review.'

/**
 * Private Microsoft Teams notification controls for one version review.
 * Only explicit user presses trigger connect, account binding, disconnect, or single-recipient delivery.
 */
export function VersionReviewTeams({ share, linkMadeAt, version, reviewers, owner, canNotify }: Props) {
  const follow = useCallback(
    (tell: (state: Followed<TeamsConnection>) => void) => followForAccount((token) => fetchTeamsConnection(share, token), tell),
    [share],
  )
  const connection = useFollowing(follow, { status: 'loading', heard: null, refusal: null })
  const [tenantId, setTenantId] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [check, setCheck] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const say = (tone: Notice['tone'], text: string) => {
    if (mounted.current) setNotice({ tone, text })
  }

  const connect = async (expectedTenant?: string) => {
    const chosen = (expectedTenant ?? tenantId).trim()
    if (!isTeamsTenantId(chosen)) {
      return say('warning', 'Enter a valid Microsoft Entra tenant ID (GUID) before connecting Teams.')
    }
    setBusy('connect')
    setNotice(null)
    const popup = openTeamsAuthWindow()
    if (popup === 'blocked') {
      setBusy(null)
      return say('warning', 'Your browser blocked the Microsoft sign-in window. Allow pop-ups for Sruja and try again.')
    }
    const reply = await withToken((token) => startTeamsConnect(share, chosen, token))
    if (!mounted.current) return
    setBusy(null)
    if (reply === null || !reply.ok) {
      popup.close()
      return say('warning', reply === null ? SIGNED_OUT : teamsRefusalReason(reply.reason, ''))
    }
    if (popup.goTo(reply.value.url) === 'invalid') {
      popup.close()
      return say('warning', 'Could not open Microsoft sign-in. Nothing was changed.')
    }
    setCheck(true)
    say('info', 'Finish in the Microsoft window. When it says Teams is connected, come back and press Check again.')
  }

  const bind = async () => {
    setBusy('bind')
    setNotice(null)
    const popup = openTeamsAuthWindow()
    if (popup === 'blocked') {
      setBusy(null)
      return say('warning', 'Your browser blocked the Microsoft sign-in window. Allow pop-ups for Sruja and try again.')
    }
    const reply = await withToken((token) => startTeamsBind(share, token))
    if (!mounted.current) return
    setBusy(null)
    if (reply === null || !reply.ok) {
      popup.close()
      return say('warning', reply === null ? SIGNED_OUT : teamsRefusalReason(reply.reason, ''))
    }
    if (popup.goTo(reply.value.url) === 'invalid') {
      popup.close()
      return say('warning', 'Could not open Microsoft sign-in. Nothing was changed.')
    }
    setCheck(true)
    say('info', 'Finish verifying your Teams account in the Microsoft window, then press Check again.')
  }

  const unbind = async () => {
    setBusy('unbind')
    setNotice(null)
    const reply = await withToken((token) => unbindTeamsAccount(share, token))
    if (!mounted.current) return
    setBusy(null)
    if (reply === null) return say('warning', SIGNED_OUT)
    say(reply.ok ? 'info' : 'warning', reply.ok ? 'Your Microsoft Teams account link was removed.' : teamsRefusalReason(reply.reason, ''))
    connection.refresh()
  }

  const disconnect = async () => {
    setBusy('disconnect')
    setNotice(null)
    const reply = await withToken((token) => disconnectTeams(share, token))
    if (!mounted.current) return
    setBusy(null)
    if (reply === null) return say('warning', SIGNED_OUT)
    say(
      reply.ok ? 'info' : 'warning',
      reply.ok
        ? 'Microsoft Teams is disconnected from this link. Previous messages stand; no new notifications will be sent.'
        : teamsRefusalReason(reply.reason, ''),
    )
    connection.refresh()
    tellSendSettled()
  }

  const notify = async (reviewer: string) => {
    setBusy(reviewer)
    setNotice(null)
    const reply = await withToken((token) => notifyReviewerInTeams(share, { linkMadeAt, version, reviewer }, token))
    if (!mounted.current) return
    setBusy(null)
    if (reply === null) return say('warning', SIGNED_OUT)
    say(
      reply.ok ? (reply.value.state === 'uncertain' ? 'warning' : 'info') : 'warning',
      reply.ok ? teamsNoticeWords(reply.value, reviewer) : teamsRefusalReason(reply.reason, reviewer),
    )
    tellSendSettled()
  }

  const state = teamsConnectionState(connection)
  if (state.kind === 'hidden') return null
  const connected = state.kind === 'ready' && state.connection.connected
  const revoked = state.kind === 'ready' && !state.connection.connected && state.connection.revoked === true
  const revokedTenantId = state.kind === 'ready' && !state.connection.connected ? state.connection.tenantId : undefined
  const bound = state.kind === 'ready' && state.connection.myBinding.bound
  const undecided = reviewers.filter((one) => one.decision === null)
  const tenantInputId = `teams-tenant-${share}-${version}`

  return (
    <div className="version-review-teams" aria-label={`Microsoft Teams notification for version ${version}`}>
      <p className="version-review-handoff__heading">Private Microsoft Teams notification</p>
      {state.kind === 'ready' && <p className="share__note">{teamsConnectionWords(state.connection, owner)}</p>}
      {state.kind === 'ready' && !connected && owner && !revoked && (
        <div className="version-review-teams__field">
          <label className="share__note" htmlFor={tenantInputId}>Microsoft Entra tenant ID</label>
          <input
            id={tenantInputId}
            type="text"
            className="input"
            value={tenantId}
            onChange={(event) => setTenantId(event.target.value)}
            placeholder="00000000-0000-0000-0000-000000000000"
            autoComplete="off"
          />
        </div>
      )}
      {state.kind === 'ready' && connected && canNotify && (
        <>
          <ul className="version-review-teams__reviewers" aria-label={`Teams reviewers of version ${version} to tell`}>
            {undecided.map((one) => (
              <li key={one.by} className="version-review-teams__reviewer">
                <span className="comments__author">{one.by}</span>
                {one.canOpen === false ? (
                  <span className="discussion__place">Can no longer open this link</span>
                ) : one.teamsNotified ? (
                  <span className="discussion__place">{teamsNotifiedWords(one.teamsNotified)}</span>
                ) : (
                  <button
                    type="button"
                    className="button"
                    aria-label={`Notify ${one.by} in Teams`}
                    aria-disabled={busy !== null}
                    onClick={() => void notify(one.by)}
                  >
                    {busy === one.by ? 'Sending…' : 'Notify in Teams'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {undecided.length === 0 && <p className="share__note">Everyone asked has decided, so there is nobody left to tell.</p>}
        </>
      )}
      <div className="discussion__buttons version-review-teams__actions">
        {state.kind === 'ready' && !connected && owner && (
          <button
            type="button"
            className="button"
            aria-disabled={busy !== null}
            onClick={() => void connect(revoked ? revokedTenantId : undefined)}
          >
            {busy === 'connect' ? 'Connecting…' : revoked ? 'Reconnect Teams' : 'Connect Teams'}
          </button>
        )}
        {state.kind === 'ready' && connected && !bound && (
          <button type="button" className="button" aria-disabled={busy !== null} onClick={() => void bind()}>
            {busy === 'bind' ? 'Verifying…' : 'Link my Teams account'}
          </button>
        )}
        {state.kind === 'ready' && connected && bound && (
          <button type="button" className="button" aria-disabled={busy !== null} onClick={() => void unbind()}>
            {busy === 'unbind' ? 'Removing…' : 'Unlink my Teams account'}
          </button>
        )}
        {check && (
          <button type="button" className="button" onClick={() => { setCheck(false); setNotice(null); connection.refresh() }}>
            Check again
          </button>
        )}
        {state.kind === 'ready' && (connected || revoked) && owner && (
          <button type="button" className="button" aria-disabled={busy !== null} onClick={() => void disconnect()}>
            {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect Teams'}
          </button>
        )}
      </div>
      <p className={notice?.tone === 'warning' ? 'share__note is-warning' : 'share__note'} role="status">{notice?.text}</p>
    </div>
  )
}
