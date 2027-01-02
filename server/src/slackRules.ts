import type { StoredReview } from './reviewDocs.ts'

/*
 * The rules of a Slack notification that need no store: what an installation and a notice request must look like, which Slack user
 * may stand for a reviewer, and what makes one assignment different from an earlier one under the same address. `slackRecords.ts`
 * runs them inside the transaction that read the link as it is.
 */

/**
 * The least a Slack app needs to tell one reviewer privately, as Slack's own pages state it: open a direct message and post to it,
 * find a user by their address, and the companion scope Slack insists on beside it. `users:read` alone would let an app list the
 * people of a workspace; the service never calls a method of it, and asks for it only because `users:read.email` must be requested
 * at the same time as `users:read`.
 */
export const SLACK_SCOPES = ['chat:write', 'users:read', 'users:read.email'] as const

export const slackScopes = (previews = false) => previews ? [...SLACK_SCOPES, 'files:write'] : [...SLACK_SCOPES]

/** How Slack writes a list of scopes, in its authorize URL and in the scopes it says it granted: separated by commas. */
export const SLACK_SCOPE_SEPARATOR = ','

/** The scopes Slack granted at an install, as its answer writes them: a text of scopes separated by commas, or by spaces. Anything else is none. */
export function readGrantedScopes(scope: unknown): string[] {
  return typeof scope === 'string' ? scope.split(/[,\s]+/).map((one) => one.trim()).filter((one) => one !== '') : []
}

/** How long the one-time state of a connect is good for, from the press in Sruja to the owner finishing it. */
export const SLACK_CONNECT_FOR = 10 * 60 * 1000

/**
 * The one-time state of a connect: the link's id, a dot, and a random nonce. The link travels in the state, so Slack's callback is
 * one fixed path for every link, and a state answers for one link alone.
 */
export const SLACK_STATE = /^([A-Za-z0-9_-]{16})\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/
export const stateOf = (id: string, nonce: string): string => `${id}.${nonce}`
export const linkInState = (state: unknown): { id: string; nonce: string } | null => {
  const matched = typeof state === 'string' ? SLACK_STATE.exec(state) : null
  return matched ? { id: matched[1]!, nonce: matched[2]! } : null
}

/**
 * One link’s Slack binding identifies the workspace and the encrypted installation it uses. The token stays on the
 * service: no answer gives it back, and no log holds it. `id` tells one installation from the next under the same workspace, so
 * a result that comes back late cannot act on a later one.
 */
export type SlackInstallation = {
  id: string
  /** Slack's id of the workspace, as the install itself said. A notice goes nowhere but this workspace. */
  teamId: string
  teamName: string
  /** A public installation stores a reference only. Older private installations held a per-link token. */
  grantId?: string
  token?: string
  /** The scopes Slack granted at the install. */
  scopes: string[]
  /** The account that installed it. The installation is the owner's alone: it goes when the owner does. */
  by: string
  at: string
  /** Set once Slack says the token no longer works: the app was uninstalled, or its grant withdrawn. */
  revoked?: true
}

/** The connect waiting for Slack's answer, kept on the link until the owner finishes it or it runs out. `finishId` is set once a finish starts. */
export type SlackPending = { state: string; by: string; at: string; redirect: string; expectedTeamId?: string; finishId?: string }

/** What a sender asks: that one reviewer of one version be told. The address is the one the review names, never a Slack id. */
export type SlackNoticeRequest = { action: 'notify'; linkMadeAt: string; version: number; reviewer: string; preview?: true; animated?: true }

/** What the owner sends to finish a connect: Slack's code and the state the owner's own connect started. */
export type SlackFinishRequest = { action: 'finish'; code: string; state: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const emailOf = (text: string): string => text.trim().toLowerCase()

/** An installation as its document keeps it, or null where it cannot be read: an unreadable one tells nobody. */
export function readSlack(stored: unknown): SlackInstallation | null {
  if (!isRecord(stored) || !isText(stored.id) || !isText(stored.teamId) || typeof stored.teamName !== 'string') return null
  if (isText(stored.grantId) === isText(stored.token)) return null
  if (!Array.isArray(stored.scopes) || !stored.scopes.every((one) => typeof one === 'string')) return null
  if (!isTime(stored.at) || typeof stored.by !== 'string') return null
  return {
    id: stored.id, teamId: stored.teamId, teamName: stored.teamName, ...(isText(stored.grantId) ? { grantId: stored.grantId } : { token: stored.token as string }), scopes: stored.scopes as string[], by: stored.by, at: stored.at,
    ...(stored.revoked === true ? { revoked: true } : {}),
  }
}

export function readSlackPending(stored: unknown): SlackPending | null {
  if (!isRecord(stored) || !isText(stored.state) || !isText(stored.by) || !isTime(stored.at) || !isText(stored.redirect)) return null
  if (stored.expectedTeamId !== undefined && !isText(stored.expectedTeamId)) return null
  if (stored.finishId !== undefined && !isText(stored.finishId)) return null
  return {
    state: stored.state, by: stored.by, at: stored.at, redirect: stored.redirect,
    ...(stored.expectedTeamId === undefined ? {} : { expectedTeamId: stored.expectedTeamId }),
    ...(stored.finishId === undefined ? {} : { finishId: stored.finishId }),
  }
}

const SLACK_TEAM_ID = /^[A-Za-z0-9_-]{1,64}$/

/** Reads the one change that connects a link to Slack, optionally naming the workspace id the owner intends to connect. */
export function readSlackConnect(value: unknown): { action: 'connect'; teamId?: string } | 'word' {
  if (!isRecord(value) || value.action !== 'connect') return 'word'
  if (value.teamId === undefined) return { action: 'connect' }
  return typeof value.teamId === 'string' && SLACK_TEAM_ID.test(value.teamId) ? { action: 'connect', teamId: value.teamId } : 'word'
}

/** Reads the owner's finishing of a connect: a code of a plausible shape and a state this service could have written. */
export function readSlackFinish(value: unknown): SlackFinishRequest | 'word' {
  if (!isRecord(value) || value.action !== 'finish') return 'word'
  const { code, state } = value
  if (typeof code !== 'string' || code === '' || code.length > 512 || !linkInState(state)) return 'word'
  return { action: 'finish', code, state: state as string }
}

/** Reads a request to tell one reviewer, or why it cannot be read. */
export function readSlackNotice(value: unknown): SlackNoticeRequest | 'reviewers' | 'word' {
  if (!isRecord(value) || value.action !== 'notify') return 'word'
  const { linkMadeAt, version, reviewer } = value
  if (typeof linkMadeAt !== 'string' || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return 'word'
  if (typeof reviewer !== 'string' || reviewer.trim() === '' || reviewer.length > 254) return 'reviewers'
  return { action: 'notify', linkMadeAt, version, reviewer: emailOf(reviewer), ...(value.preview === true ? { preview: true, ...(value.animated === true ? { animated: true as const } : {}) } : {}) }
}

/**
 * Whether an installation was granted every scope a notice needs, the companion scope included: Slack granted it at the install or
 * withheld it, and a notice asked of a token without one is refused before anything is sent. One without them is kept, and tells nobody.
 */
export function slackCanNotify(installation: SlackInstallation): boolean {
  return SLACK_SCOPES.every((one) => installation.scopes.includes(one)) && installation.revoked !== true
}

/** Whether an installation still belongs to the owner of the link: one left behind by an earlier owner is not theirs to use. */
export const slackInstalledBy = (installation: SlackInstallation | null | undefined, ownerUid: string): boolean =>
  installation !== undefined && installation !== null && installation.by === ownerUid

/** The workspace of an installation as a sender is told of it: its id and name, and never its token. */
export const slackWorkspaceOf = ({ teamId, teamName, at }: SlackInstallation) => ({ id: teamId, name: teamName, at })

/**
 * The Slack user who stands for the reviewer the review named, as `users.lookupByEmail` told of them, or why none does.
 * The workspace is the installation's own, and Slack must say so of the user: a user of another team, or one whose team is not
 * told, is refused; a guest, a bot or a deactivated account is refused; and the address Slack holds must be the one the review
 * named, whatever was asked for. Never a name. Slack writes a member's id with a `U` and an organisation's with a `W`.
 */
export function slackRecipientOf(teamId: string, email: string, user: unknown): { id: string } | 'slack-unmapped' | 'slack-team' | 'slack-guest' {
  if (!isRecord(user) || typeof user.id !== 'string' || !/^[UW][A-Z0-9]+$/.test(user.id)) return 'slack-unmapped'
  if (user.team_id !== teamId) return 'slack-team'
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

/** Stable key for one reviewer's notice in one Slack workspace and assignment generation, so switching workspaces cannot drop an earlier send. */
export const noticeHistoryKey = (teamId: string, generation: number, email: string): string => JSON.stringify([teamId, generation, emailOf(email)])

/** The stored notice entry for this workspace, assignment generation and address, checking the per-workspace history before the legacy single slot. */
export function noticeEntryFor(review: StoredReview, teamId: string, email: string, generation: number) {
  const normalized = emailOf(email)
  const kept = review.notifiedByWorkspace?.[noticeHistoryKey(teamId, generation, normalized)]
  if (kept) return kept
  const legacy = review.notified?.[normalized]
  return legacy && legacy.teamId === teamId && legacy.generation === generation ? legacy : undefined
}

/**
 * Whether a notice to this assignment of this reviewer was claimed in this workspace already. A claim that was sent, or
 * whose outcome is not known, is kept: nothing is posted twice for one assignment, even after disconnecting, connecting
 * another workspace, and reconnecting to the first. One that failed outright may be tried again.
 */
export function alreadyNotified(review: StoredReview, teamId: string, email: string, generation: number): 'sent' | 'uncertain' | 'sending' | null {
  const entry = noticeEntryFor(review, teamId, email, generation)
  if (!entry) return null
  return entry.state === 'sent' ? 'sent' : entry.state === 'pending' ? 'sending' : entry.state === 'uncertain' ? 'uncertain' : null
}
