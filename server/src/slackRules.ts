import type { StoredReview } from './reviewDocs.ts'

/*
 * The rules of a Slack notification that need no store: what an installation and a notice request must look like,
 * which Slack user may stand for a reviewer, and what makes one assignment different from an earlier one under the
 * same address. `slackRecords.ts` runs them inside the transaction that read the link as it is.
 */

/**
 * The least a Slack app needs to tell one reviewer privately, as Slack's own pages state it: open a direct message and post to it,
 * find a user by their address, and the companion scope Slack insists on beside it. `users:read` alone would let an app list the
 * people of a workspace; the service never calls a method of it, and asks for it only because `users:read.email` must be requested
 * at the same time as `users:read`.
 */
export const SLACK_SCOPES = ['chat:write', 'users:read', 'users:read.email'] as const

/** How Slack writes a list of scopes, in its authorize URL and in the scopes it says it granted: separated by commas. */
export const SLACK_SCOPE_SEPARATOR = ','

/** The scopes Slack granted at an install, as its answer writes them: a text of scopes separated by commas, or by spaces. Anything else is none. */
export function readGrantedScopes(scope: unknown): string[] {
  return typeof scope === 'string' ? scope.split(/[,\s]+/).map((one) => one.trim()).filter((one) => one !== '') : []
}

/** How long the one-time state of a connect is good for, from the press in Sruja to Slack's answer. */
export const SLACK_CONNECT_FOR = 10 * 60 * 1000

/**
 * One link's Slack installation: which workspace, and the bot token that speaks for the app there. The token stays on the
 * service: no answer gives it back, and no log holds it.
 */
export type SlackInstallation = {
  /** Slack's id of the workspace, as the install itself said. A notice goes nowhere but this workspace. */
  teamId: string
  teamName: string
  token: string
  /** The scopes Slack granted at the install. */
  scopes: string[]
  /** The account that installed it. */
  by: string
  at: string
  /** Set once Slack says the token no longer works: the app was uninstalled, or its grant withdrawn. */
  revoked?: true
}

/** The one-time state of a connect, kept on the link until Slack answers or it runs out. */
export type SlackPending = { state: string; by: string; at: string; redirect: string }

/** What a sender asks: that one reviewer of one version be told. The address is the one the review names, never a Slack id. */
export type SlackNoticeRequest = { action: 'notify'; linkMadeAt: string; version: number; reviewer: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const emailOf = (text: string): string => text.trim().toLowerCase()

/** An installation as its document keeps it, or null where it cannot be read: an unreadable one tells nobody. */
export function readSlack(stored: unknown): SlackInstallation | null {
  if (!isRecord(stored) || !isText(stored.teamId) || !isText(stored.token) || typeof stored.teamName !== 'string') return null
  if (!Array.isArray(stored.scopes) || !stored.scopes.every((one) => typeof one === 'string')) return null
  if (!isTime(stored.at) || typeof stored.by !== 'string') return null
  return {
    teamId: stored.teamId, teamName: stored.teamName, token: stored.token, scopes: stored.scopes as string[], by: stored.by, at: stored.at,
    ...(stored.revoked === true ? { revoked: true } : {}),
  }
}

export function readSlackPending(stored: unknown): SlackPending | null {
  if (!isRecord(stored) || !isText(stored.state) || !isText(stored.by) || !isTime(stored.at) || !isText(stored.redirect)) return null
  return { state: stored.state, by: stored.by, at: stored.at, redirect: stored.redirect }
}

/** Reads the one change that connects a link to Slack, which carries nothing but its name. */
export function readSlackConnect(value: unknown): { action: 'connect' } | 'word' {
  return isRecord(value) && value.action === 'connect' ? { action: 'connect' } : 'word'
}

/** Reads a request to tell one reviewer, or why it cannot be read. */
export function readSlackNotice(value: unknown): SlackNoticeRequest | 'reviewers' | 'word' {
  if (!isRecord(value) || value.action !== 'notify') return 'word'
  const { linkMadeAt, version, reviewer } = value
  if (typeof linkMadeAt !== 'string' || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return 'word'
  if (typeof reviewer !== 'string' || reviewer.trim() === '' || reviewer.length > 254) return 'reviewers'
  return { action: 'notify', linkMadeAt, version, reviewer: emailOf(reviewer) }
}

/**
 * Whether an installation was granted every scope a notice needs, the companion scope included: Slack granted it at the install or
 * withheld it, and a notice asked of a token without one is refused before anything is sent. One without them is kept, and tells nobody.
 */
export function slackCanNotify(installation: SlackInstallation): boolean {
  return SLACK_SCOPES.every((one) => installation.scopes.includes(one)) && installation.revoked !== true
}

/** The workspace of an installation as a sender is told of it: its id and name, and never its token. */
export const slackWorkspaceOf = ({ teamId, teamName, at }: SlackInstallation) => ({ id: teamId, name: teamName, at })

/**
 * The Slack user who stands for the reviewer the review named, as `users.lookupByEmail` told of them, or why none does.
 * The workspace is the installation's own, so a user of another team is refused; a guest, a bot or a deactivated account
 * is refused; and the address Slack holds must be the one the review named, whatever was asked for. Never a name.
 */
export function slackRecipientOf(teamId: string, email: string, user: unknown): { id: string } | 'slack-unmapped' | 'slack-team' | 'slack-guest' {
  if (!isRecord(user) || typeof user.id !== 'string' || !/^U[A-Z0-9]+$/.test(user.id)) return 'slack-unmapped'
  // An app installed across an organization can be asked from any of its workspaces: the person must be of this one.
  if (user.team_id !== undefined && user.team_id !== teamId) return 'slack-team'
  if (user.is_bot === true || user.is_app_user === true || user.deleted === true || user.is_restricted === true || user.is_ultra_restricted === true) return 'slack-guest'
  const profile = isRecord(user.profile) ? user.profile : {}
  const held = profile.email ?? user.email
  return typeof held === 'string' && emailOf(held) === emailOf(email) ? { id: user.id } : 'slack-unmapped'
}

/**
 * Which assignment of a reviewer this is: how many times this address has been put in a reviewer's place by a replacement.
 * A reviewer told once who is replaced and put back is a new assignment, and is told again; one who stays is not.
 */
export const generationOf = (review: StoredReview, email: string): number => (review.replaced ?? []).filter((one) => emailOf(one.to) === emailOf(email)).length

/**
 * Whether a notice to this assignment of this reviewer was claimed in this workspace already. A claim that was sent, or
 * whose outcome is not known, is kept: nothing is posted twice for one assignment. One that failed outright may be tried again.
 */
export function alreadyNotified(review: StoredReview, teamId: string, email: string, generation: number): 'sent' | 'uncertain' | 'sending' | null {
  const entry = review.notified?.[emailOf(email)]
  if (!entry || entry.teamId !== teamId || entry.generation !== generation) return null
  return entry.state === 'sent' ? 'sent' : entry.state === 'pending' ? 'sending' : entry.state === 'uncertain' ? 'uncertain' : null
}
