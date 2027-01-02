import type { SlackConnection, SlackFinishOutcome, SlackNotice } from '../io/linkSlack.ts'
import type { ReviewerNotice } from '../io/linkReview.ts'
import type { Refusal } from '../io/shareRequest.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import type { Followed } from './followForAccount.ts'

/* The words and the state of the Slack notification block on a review card. No React here: `VersionReviewSlack.tsx` draws them. */

export type SlackPopupResult = 'blocked'

/** The window a connect happens in, opened before its address is known. */
export type SlackPopup = {
  /** Sends the window to a page of Slack's own. Anything else is refused and the window is left where it is. */
  goTo: (url: string) => 'gone' | 'invalid'
  close: () => void
}

type PopupHandle = { opener: unknown; location: unknown; close(): void } | null
type WindowOpener = (url: string, target: string, features: string) => PopupHandle

/** Whether an address is a page of Slack's own over https. */
const isSlackPage = (url: string): boolean => {
  try {
    const page = new URL(url)
    return page.protocol === 'https:' && page.hostname === 'slack.com'
  } catch {
    return false
  }
}

/**
 * Opens an empty window inside the user's click and severs its opener, so that a browser does not block the page Slack owns when
 * the service names it a moment later, and so that Slack cannot reach back into the page. `'blocked'` when the browser refused.
 */
export function openSlackWindow(opener: WindowOpener = (targetUrl, target, features) => window.open(targetUrl, target, features) as PopupHandle): SlackPopup | SlackPopupResult {
  let popup: PopupHandle
  try {
    popup = opener('', '_blank', 'popup,width=600,height=700')
  } catch {
    return 'blocked'
  }
  if (!popup) return 'blocked'
  try {
    popup.opener = null
  } catch {
    // Some embedded contexts or test mocks expose a non-writable opener property.
  }
  return {
    goTo: (url) => {
      if (!isSlackPage(url)) return 'invalid'
      popup!.location = url
      return 'gone'
    },
    close: () => popup!.close(),
  }
}

/** What the block makes of what the service told it about the workspace: a connection to show, a check under way, or nothing to show. */
export type SlackConnectionState = { kind: 'checking' } | { kind: 'ready'; connection: SlackConnection } | { kind: 'hidden' }

/**
 * Hides the block wherever the Slack routes say nothing useful to this person: a service without them, a sign-in that has
 * run out, or a link they can no longer open. The handoff above says the last two in its own words.
 */
export function slackConnectionState(followed: Followed<SlackConnection>): SlackConnectionState {
  if (followed.status === 'loading') return { kind: 'checking' }
  if (followed.status !== 'ready' || !followed.heard) return { kind: 'hidden' }
  return { kind: 'ready', connection: followed.heard }
}

/** What is said of the workspace, or of there being none, for an owner or for a publisher. */
export function slackConnectionWords(connection: SlackConnection, owner: boolean): string {
  if (connection.connected) {
    const label = `${connection.workspace.name} (${connection.workspace.id})`
    if (connection.previews) return `Connected to the Slack workspace ${label}. Private messages include the version number and link. Choose a preview separately for each reviewer.`
    return `Connected to the Slack workspace ${label}. Only the reviewers you name get a private message with the version number and a link to that version: no diagram data, notes, or email addresses, and nothing posted to a channel.`
  }
  if (owner && connection.available) {
    return 'Sruja is installed in ' + connection.available + '. Choose Use workspace to verify your Slack membership and connect only this link. You choose when to send a message.'
  }
  if (connection.revoked) {
    return owner
      ? 'This Slack connection is no longer active. Connect it again to send messages or disconnect this link. You can still copy the message.'
      : 'Slack was disconnected from this link. The owner can connect it again; copy the message instead.'
  }
  return owner
    ? 'Connect this link to your Slack workspace. Use your Sruja email. Slack lets Sruja match reviewers by email. Connecting sends no messages.'
    : 'The owner can connect Slack to this link to send private notifications. Copy the message instead.'
}

/** What is said beside a reviewer who was already told, so the button is not offered again. */
export function slackNotifiedWords(notice: ReviewerNotice): string {
  if (notice.state === 'sending') return 'Message on its way'
  return notice.state === 'uncertain' ? 'May have been sent. Check Slack before sending again' : 'Told in Slack'
}

/** What is said of the service's answer to a notice. Never that a message was delivered where the service did not say so. */
export function slackNoticeWords(notice: SlackNotice, reviewer: string): string {
  if (notice.duplicate) {
    if (notice.state === 'sending') return `A message to ${reviewer} is already on its way. Nothing was sent again.`
    if (notice.state === 'uncertain') return `Slack may already have been asked to tell ${reviewer}. Check there before trying again; nothing was sent again.`
    return `${reviewer} was already told in Slack. Nothing was sent again.`
  }
  if (notice.state === 'sent' && notice.preview !== undefined) {
    return notice.preview ? `Told ${reviewer} in Slack with a diagram preview.` : `Told ${reviewer} in Slack. The preview was unavailable, so the card has only the link.`
  }
  return notice.state === 'uncertain'
    ? `Slack did not confirm the message to ${reviewer}. Check Slack before trying again, or copy the link. Your review request is still saved.`
    : `Told ${reviewer} in Slack. The private message links to this version.`
}

/** What the window Slack sent back says of the finished connect. It never says the workspace is connected where the service did not. */
export function slackFinishWords(outcome: SlackFinishOutcome): string {
  if (outcome.kind === 'connected') {
    const label = outcome.workspaceId ? `${outcome.workspace} (${outcome.workspaceId})` : outcome.workspace
    return `Slack is connected to this link through the workspace ${label}. You can close this window and go back to Sruja.`
  }
  if (outcome.kind === 'signed-out') return 'Sign in to Sruja as the owner of this link to finish connecting Slack.'
  switch (outcome.reason) {
    case 'word':
      return 'This Slack window was not opened from the account that owns this link, so the workspace was not connected. Go back to Sruja as the owner and connect again.'
    case 'slack-conflict':
      return 'Slack returned a changed installation, conflict, or recent revocation for this workspace, so nothing was connected. Go back to Sruja and try connecting again.'
    case 'none':
      return 'This connect was already finished or has run out, so nothing was connected. Go back to Sruja and connect again.'
    case 'restricted':
      return 'This account can no longer open the link, so the workspace was not connected.'
    case 'slack-owner':
      return 'The Slack account that approved is not the one with the address you sign in to Sruja with, so the workspace was not connected. Approve as yourself in Slack, or make sure you are signed in to Sruja with the same email address.'
    case 'slack-team':
      return 'Slack approved a different workspace than expected, so nothing was connected. Go back to Sruja and connect the expected workspace.'
    case 'slack-scope':
      return 'The Slack app was not given every permission Sruja needs to confirm your account, so the workspace was not connected. Go back to Sruja and connect again with every requested permission.'
    case 'slack-limited':
      return 'Slack asked Sruja to wait a moment, so the workspace was not connected. Go back to Sruja and try connecting again in a minute.'
    case 'slack-refused':
      return 'Slack did not accept the connection request or its code expired, so the workspace was not connected. Go back to Sruja and connect again.'
    case 'unknown':
      return 'Could not confirm the Slack connection right now, so the workspace was not connected. Go back to Sruja and try connecting again.'
    default:
      return shareRefusalReason(outcome.reason, 'link')
  }
}

/**
 * Why a notice was not sent, in words for the sender. Each says the review request stands, and points to the copy fallback where
 * that is the way on. The words of the other refusals are the share service's own.
 */
export function slackRefusalReason(reason: Refusal, reviewer: string): string {
  switch (reason) {
    case 'slack-withdrawn':
      return 'The link, the review or the Slack workspace changed while Slack was finding the person, so nothing was sent. Check the review and try again, or copy the message instead.'
    case 'slack-none':
      return 'Slack is not connected to this link, so nothing was sent. The owner can connect it here; copy the message instead.'
    case 'slack-revoked':
      return 'Slack no longer accepts this link’s app, so nothing was sent. The owner must connect Slack again; copy the message instead.'
    case 'slack-scope':
      return `The Slack app was not given every permission Sruja needs, so nothing was sent to ${reviewer}. The owner must connect again with them; copy the message instead.`
    case 'slack-unmapped':
      return `Slack has no account with the address ${reviewer} in this workspace, so nothing was sent. Check the address, or copy the message instead.`
    case 'slack-guest':
      return `${reviewer} is a guest or a bot in Slack, so nothing was sent. Copy the message instead.`
    case 'slack-team':
      return reviewer === ''
        ? 'This link is already connected to a different Slack workspace. Disconnect it first to switch workspaces.'
        : `${reviewer} is not in the connected Slack workspace, so nothing was sent. Copy the message instead.`
    case 'slack-conflict':
      return 'This Slack connection conflicted with an existing or recently revoked workspace installation, so nothing was changed. Try connecting again.'
    case 'slack-limited':
      return 'Slack asked Sruja to wait a moment, so nothing was sent. Try again in a minute.'
    case 'slack-refused':
      return 'Slack did not take the message, so nothing was sent. Try again, or copy the message instead.'
    case 'reviewer-gone':
      return `${reviewer} is no longer a reviewer of this version, so nothing was sent.`
    case 'reviewer-decided':
      return `${reviewer} has already decided, so nothing was sent.`
    case 'reviewer-shut-out':
      return `${reviewer} can no longer open this link, so nothing was sent. Ask the owner to add them again, or ask someone else instead.`
    default:
      return shareRefusalReason(reason, 'link')
  }
}
