import { useState } from 'react'
import type { ReviewerView } from '../io/linkReview.ts'
import { notifyReviewerInSlack } from '../io/linkSlack.ts'
import { notifyInChat } from '../io/teamReview.ts'
import { withToken } from '../io/withToken.ts'
import { tellSendSettled } from './discussionSends.ts'
import { SlackSend } from './SlackSend.tsx'
import { slackNoticeWords } from './versionReviewSlack.ts'
import './version-review-slack.css'

type Props = { share: string; linkMadeAt: string; version: number; reviewers: ReviewerView[]; slack: boolean; previews?: boolean }

export function ReviewDelivery({ share, linkMadeAt, version, reviewers, slack, previews }: Props) {
  const [channel, choose] = useState('chat')
  const [busy, sending] = useState('')
  const [status, report] = useState('')
  const selected = slack ? channel : 'chat'
  const pending = reviewers.filter(one => !one.decision)
  if (!pending.length) return null

  async function send(one: ReviewerView, preview: boolean, animated: boolean) {
    if (busy) return
    sending(one.by)
    report('')
    const target = { version, linkMadeAt, reviewer: one.by }
    const result = await withToken(async token => {
      const messages = await Promise.all([
        selected !== 'slack' && one.chatAvailable && !one.chatNotified &&
          notifyInChat(share, { action: 'chat-notify', ...target }, token).then(r => r.ok ? 'Google Chat: ' + r.value.state : 'Check the Google Chat app and reviewer access.'),
        selected !== 'chat' && !one.notified &&
          notifyReviewerInSlack(share, preview ? { ...target, preview: true, ...(animated ? { animated: true as const } : {}) } : target, token).then(r =>
            r.ok ? slackNoticeWords(r.value, one.by) : 'Check the Slack connection and reviewer access.'),
      ])
      return { ok: true as const, value: messages.filter(Boolean).join(' · ') }
    }).catch(() => null)
    report(result?.ok ? one.by + ' — ' + result.value : 'Check delivery status before retrying.')
    sending('')
    tellSendSettled()
  }

  return <div className="version-review-slack">
    <label className="version-review-handoff__heading">Send private review cards via{' '}
      <select name="reviewChannel" className="button" value={selected} disabled={!!busy} onChange={event => choose(event.target.value)}>
        <option value="chat">Google Chat</option>
        {slack && <option value="slack">Slack</option>}
        {slack && <option value="both">Slack and Google Chat</option>}
      </select>
    </label>
    <p className="share__note">By default, cards share the version number and link. Reviewers need the Google Chat app for Chat delivery.</p>
    {pending.map(one => {
      const channels = [selected !== 'chat' && !one.notified && 'Slack',
        selected !== 'slack' && one.chatAvailable && !one.chatNotified && 'Google Chat'].filter(Boolean).join(' and ')
      return <div className="version-review-slack__reviewer" key={one.by}>
        <span className="comments__author">{one.by}</span>
        {one.notified && <span>Slack: {one.notified.state}</span>}
        {one.chatNotified && <span>Google Chat: {one.chatNotified.state}</span>}
        {!one.chatAvailable && selected !== 'slack' && <span>Google Chat unavailable</span>}
        {one.canOpen === false ? <span>Can no longer open this link</span> : channels &&
          <SlackSend key={JSON.stringify([share, linkMadeAt, version, channels, previews])} reviewer={one.by} channels={channels}
            busy={busy} previews={!!previews && selected !== 'chat' && !one.notified} send={(preview, animated) => void send(one, preview, animated)} />}
      </div>
    })}
    <p className="share__note" role="status">{status}</p>
  </div>
}
