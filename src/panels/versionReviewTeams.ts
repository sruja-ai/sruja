import type { ReviewerNotice } from '../io/linkReview.ts'
import type { TeamsConnection, TeamsFinishOutcome, TeamsNotice } from '../io/linkTeams.ts'
import { shareRefusalReason, type Refusal } from '../io/shareRequest.ts'
import type { Followed } from './followForAccount.ts'

/* Pure helpers and wording for the private Microsoft Teams review notification block (#1079). */

export type TeamsPopup = {
  goTo: (url: string) => 'gone' | 'invalid'
  close: () => void
}

type PopupHandle = { opener: unknown; location: unknown; close(): void } | null
type WindowOpener = (url: string, target: string, features: string) => PopupHandle

const TENANT_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isTeamsTenantId = (value: string): boolean => TENANT_GUID.test(value.trim())

const isMicrosoftAuthPage = (url: string): boolean => {
  try {
    const page = new URL(url)
    return page.protocol === 'https:' && page.hostname === 'login.microsoftonline.com'
  } catch {
    return false
  }
}

export function openTeamsAuthWindow(
  opener: WindowOpener = (targetUrl, target, features) => window.open(targetUrl, target, features) as PopupHandle,
): TeamsPopup | 'blocked' {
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
    // Some embedded browsers expose a non-writable opener property.
  }
  return {
    goTo: (url) => {
      if (!isMicrosoftAuthPage(url)) return 'invalid'
      popup!.location = url
      return 'gone'
    },
    close: () => popup!.close(),
  }
}

export type TeamsConnectionState = { kind: 'checking' } | { kind: 'ready'; connection: TeamsConnection } | { kind: 'hidden' }

export function teamsConnectionState(followed: Followed<TeamsConnection>): TeamsConnectionState {
  if (followed.status === 'loading') return { kind: 'checking' }
  if (followed.status !== 'ready' || !followed.heard) return { kind: 'hidden' }
  return { kind: 'ready', connection: followed.heard }
}

export function teamsConnectionWords(connection: TeamsConnection, owner: boolean): string {
  if (connection.connected) {
    return connection.installation
      ? `Connected to Microsoft Teams tenant ${connection.installation.tenantId}. Only reviewers who verified their Teams account receive a private card with the version number and link—no diagram data, notes, channel posts, or email.`
      : 'Microsoft Teams is connected to this link. Link your Teams account to receive private review notifications with the version number and link.'
  }
  if (connection.revoked) {
    return owner
      ? 'Microsoft Teams no longer accepts this link’s installation. Reconnect the same tenant or disconnect to choose another; until then, copy the message instead.'
      : 'Microsoft Teams was disconnected from this link. The owner can reconnect it; copy the message instead.'
  }
  return owner
    ? 'Connect this link to your single Microsoft Teams tenant to send private review cards. No channel is posted to and no automatic email is sent.'
    : 'The owner can connect Microsoft Teams to this link for private review notifications. Copy the message instead.'
}

export function teamsNotifiedWords(notice: ReviewerNotice): string {
  if (notice.state === 'sending') return 'Message on its way'
  return notice.state === 'uncertain' ? 'May have been sent. Check Teams before sending again' : 'Told in Teams'
}

export function teamsNoticeWords(notice: TeamsNotice, reviewer: string): string {
  if (notice.duplicate) {
    if (notice.state === 'sending') return `A Teams message to ${reviewer} is already on its way. Nothing was sent again.`
    if (notice.state === 'uncertain') return `Teams may already have been asked to tell ${reviewer}. Check there before trying again; nothing was sent again.`
    return `${reviewer} was already told in Teams. Nothing was sent again.`
  }
  return notice.state === 'uncertain'
    ? `Teams did not confirm the message to ${reviewer}. Check Teams before trying again, or copy the link. Your review request is still saved.`
    : `Told ${reviewer} in Teams. They decide in Sruja; nothing else was sent.`
}

export function teamsFinishWords(outcome: TeamsFinishOutcome): string {
  if (outcome.kind === 'connected') {
    return `Microsoft Teams is connected to this link for tenant ${outcome.tenantId}. You can close this window and return to Sruja.`
  }
  if (outcome.kind === 'bound') {
    return 'Your Microsoft Teams account is verified and linked to your Sruja account for this link. You can close this window and return to Sruja.'
  }
  if (outcome.kind === 'signed-out') {
    return outcome.handoff.purpose === 'connect'
      ? 'Sign in to Sruja as the owner of this link to finish connecting Microsoft Teams.'
      : 'Sign in to Sruja to finish verifying your Microsoft Teams account.'
  }
  return teamsRefusalReason(outcome.reason, '')
}

export function teamsRefusalReason(reason: Refusal, reviewer: string): string {
  const who = reviewer === '' ? 'the reviewer' : reviewer
  switch (reason) {
    case 'teams-unmapped':
      return `No verified Teams account is linked for ${who} in this tenant, so nothing was sent. Ask them to link their Teams account here, or copy the message instead.`
    case 'teams-guest':
      return `${who} is a guest or external account in Microsoft Entra, so nothing was sent. Copy the message instead.`
    case 'teams-bot':
      return `${who} appears to be a bot account, so nothing was sent. Copy the message instead.`
    case 'teams-disabled':
      return `${who} is disabled in Microsoft Entra, so nothing was sent. Copy the message instead.`
    case 'teams-tenant-mismatch':
      return 'The Microsoft account belongs to a different tenant, so nothing was changed or sent.'
    case 'teams-account-mismatch':
    case 'teams-binding-unverified':
    case 'teams-binding-revoked':
      return `The verified Teams binding for ${who} is missing or no longer valid, so nothing was sent. Link it again or copy the message instead.`
    case 'teams-email-mismatch':
      return `The Teams account email did not match ${who}, so nothing was sent.`
    case 'teams-not-installed':
      return `Teams couldn’t deliver a private message to ${who}. They may need to install or unblock the Sruja app. Copy the message instead.`
    case 'teams-limited':
      return 'Microsoft Teams asked Sruja to wait before trying again. Nothing was sent.'
    case 'teams-refused':
    case 'teams-lookup-unavailable':
      return 'Microsoft Teams did not accept the request, so nothing was sent. Try again or copy the message instead.'
    case 'installation-inactive':
    case 'installation-disconnected':
    case 'installation-stale':
      return 'Microsoft Teams is not actively connected to this link, so nothing was sent. Copy the message instead.'
    case 'installation-revoked':
      return 'Microsoft Teams no longer accepts this installation, so nothing was sent. The owner must reconnect it or copy the message instead.'
    case 'ownership-changed':
      return 'Link ownership changed, so the previous Teams installation is inactive and nothing was sent.'
    case 'assignment-stale':
      return `${who} is no longer assigned to this version, so nothing was sent.`
    case 'reviewer-decided':
      return `${who} has already decided, so nothing was sent.`
    case 'reviewer-access-lost':
      return `${who} can no longer open this link, so nothing was sent.`
    case 'pre-send-guard-unavailable':
    case 'pre-send-guard-error':
      return 'Final authorization check could not complete, so nothing was sent. Try again or copy the message instead.'
    default:
      return shareRefusalReason(reason, 'link')
  }
}
