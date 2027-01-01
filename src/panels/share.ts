/*
 * What the sheet for sharing a diagram shows, worked out from what is known. Like the rows of the More sheet
 * (more.ts), it is plain data: the sheet only has to draw it, and the part that asks the service keeps it up to date.
 */

import { isGithubSignInOn } from '../io/githubSignIn.ts'
import type { Audience } from '../io/linkAccess.ts'
import type { TeamHook } from '../io/share.ts'

/**
 * Why this person cannot make a team link yet. `account-unchecked`: signed in, but the sign-in carries no result of the
 * service's account check, because it is older than personal team links, the check never ran, or it could not be read. `check-unfinished`: the
 * check was tried at the last sign-in and did not complete. `service-not-asked`: the service has not said what it allows.
 */
export type TeamLinkBlocker = 'signed-out' | 'account-unchecked' | 'check-unfinished' | 'workspace-required' | 'service-not-asked'

export type ShareSheet = {
  /**
   * What the service asks for before it keeps a share: the key of a check that a person is asking, `none` where it asks
   * for nothing, `asking` until it has said, and `no-answer` where it said nothing.
   */
  check: 'asking' | 'none' | 'no-answer' | string
  /** The link this browser made for the diagram, if it made one. */
  link: { url: string; until: string; /** Whether the diagram has changed since the link was made or last sent. */ changed: boolean } | null
  /** Whether the diagram is more than a link may hold. */
  tooLarge: boolean
  /** What is being asked of the service now. */
  doing: 'nothing' | 'sending' | 'ending'
  /** Whether a link can be asked for now: a proof of a person is had, where one is asked for. */
  ready: boolean
  /** Why the last ask came to nothing, in words, if it did. */
  trouble: string | null
  copying: 'idle' | 'copied' | 'refused'
  /** Whether the sheet is asking whether its link should be stopped. */
  stopping: boolean
  /** Whether the copy sent carries where each value came from, or only the origin of an unconfirmed guess. */
  includeEvidence: boolean
  /** Whether Firebase sign-in is set up in this build, so team mode is real. */
  canTeam: boolean
  /** True while the person can make a team link. */
  teamReady: boolean
  /** Why `teamReady` is false. Null when it is true. */
  teamBlocker?: TeamLinkBlocker | null
  restrictedEnabled?: boolean
  personalEnabled?: boolean
  personalTeam?: boolean
  mode: 'link' | 'team'
  teamAudience?: Audience
  readerEmails?: string
  teamTitle?: string
  teamDays?: 30 | 90 | 365
  /** The team link this sheet is its own of (the owner's), with what a publish of the next version is doing. */
  team?: TeamPublish
  /** The channels the owner's own team link is told on. A copy shows none: channels are the owner's to set. */
  hooks?: TeamHooks
  /** The team link a copy of someone else's was opened from, with whether this person watches it. */
  copy?: { share: string; url: string; watching: boolean; saving?: boolean; trouble: string | null }
  /** True while the team link on the sheet was made by this very sheet, so it is said where the next versions go. */
  madeTeamHere?: boolean
}

/** The owner's channels block: the channels on the link, an add on its way, what the field holds, and why the last ask came to nothing. */
export type TeamHooks = { list: TeamHook[]; adding: boolean; url: string; trouble: string | null }

/** The owner's own team link, as the sheet shows it and as a publish moves it along. */
export type TeamPublish = {
  url: string
  /** When the link was last known to stop working, as the service said it. */
  until: string
  /** The version the sheet stands on: what it last published, or last heard of. Null where it has heard of none. */
  version: number | null
  /** Whether a publish is on its way. */
  publishing: boolean
  /** Whether the latest version is being fetched and opened. */
  reloading?: boolean
  /** Whether the last publish was beaten by a newer one, so the latest is wanted before the next. */
  conflict: boolean
  /** The service took away this account’s right to publish. */
  accessLost?: boolean
  note: string
  /** What the team will be told of the next publish, one change to a line. Null where none is worked out yet. */
  summary: string | null
}

/** What the sheet can be asked to do. */
export type ShareActions = {
  make: () => void
  makeTeam: (input: { title: string; days: 30 | 90 | 365 }) => void
  setMode: (mode: 'link' | 'team') => void
  setReaderEmails: (emails: string) => void
  setTeamAudience: (choice: Audience) => void
  setTeamTitle: (title: string) => void
  setTeamDays: (days: 30 | 90 | 365) => void
  /** Keeps what the owner says changed, while they type it. */
  setTeamNote: (note: string) => void
  /** Publishes the next version of this sheet's team link, with the note on it. */
  /** `shown` is the audience the sheet names as the press lands. The service publishes to no other. */
  publishTeam: (note: string, shown?: Audience) => void
  /** Brings the sheet back onto the latest published version, where a publish was beaten. */
  reloadLatest: () => void
  /** Starts or stops watching the link a copy came from. */
  toggleCopyWatch: () => void
  /** Keeps what the owner pastes of a channel's webhook url, while they type it. */
  setHookUrl: (url: string) => void
  /** Tells the team link on one more channel, the webhook url taken from the field. */
  addHook: () => void
  /** Takes one channel away. */
  removeHook: (n: number) => void
  /** Sends the test message to one channel. */
  testHook: (n: number) => void
  copy: () => void
  /** Whether the copy sent carries where each value came from. */
  setIncludeEvidence: (include: boolean) => void
  askToStop: () => void
  keep: () => void
  stop: () => void
  download: () => void
  /** Opens the settings of the sheet's own team link. */
  linkSettings: () => void
  /** Leaves Publish for the Share sheet, where an encrypted copy can be made for anyone. */
  shareCopy: () => void
  close: () => void
}

/** Returns the state of a team link with no publish on its way and nothing typed yet. */
export function idleTeamPublish(url: string, until: string, version: number | null): TeamPublish {
  return { url, until, version, publishing: false, conflict: false, note: '', summary: null }
}

/** The sheet as it is before anything is known. */
export const NOTHING_ASKED: ShareSheet = {
  check: 'asking',
  link: null,
  tooLarge: false,
  doing: 'nothing',
  ready: false,
  trouble: null,
  copying: 'idle',
  stopping: false,
  includeEvidence: false,
  canTeam: false,
  teamReady: false,
  mode: 'link',
  teamTitle: '',
  teamDays: 90,
}

const TEAM_BLOCKER_NOTES: Record<TeamLinkBlocker, string | null> = {
  'signed-out': 'Sign in with Google to make team links.',
  'account-unchecked': 'You are signed in, but we cannot tell yet whether this account can make team links. Sign in again to check it.',
  'check-unfinished': 'You are signed in, but we could not finish checking your account. Sign in again to make team links.',
  'workspace-required': 'This service requires a Google Workspace account for new team links.',
  // The answer takes a moment, and may be that nothing more is needed.
  'service-not-asked': null,
}

/** Returns why My team cannot be chosen and what to do about it, or null when it can be or there is nothing to do but wait. */
export function teamBlockerNote(sheet: Pick<ShareSheet, 'teamReady' | 'teamBlocker'>): string | null {
  if (sheet.teamReady) return null
  const blocker = sheet.teamBlocker ?? 'signed-out'
  return blocker === 'signed-out' && isGithubSignInOn() ? 'Sign in to make team links.' : TEAM_BLOCKER_NOTES[blocker]
}

/** Returns why the button that makes or updates a link is disabled, or null when it is enabled, already sending, or explained by `teamBlockerNote`. */
export function makeLinkWaitReason(sheet: ShareSheet): string | null {
  if (sheet.doing !== 'nothing') return null
  // Nothing is made while the service's answer is on its way, and the choice of a team link stands closed with it.
  if (sheet.check === 'asking') return 'Getting ready to make a link…'
  if (sheet.mode === 'team' ? sheet.teamReady || teamBlockerNote(sheet) !== null : sheet.ready) return null
  return sheet.mode === 'team' ? 'Getting ready to make a link…' : 'This will be ready once the check above is done.'
}

/** When a link stops working, in words: when it will, or that it has. */
export function worksUntil(until: string, now: number = Date.now()): string {
  const at = Date.parse(until)
  if (Number.isNaN(at)) return ''
  const day = new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  return at < now ? `This link stopped working on ${day}.` : `This link works until ${day}.`
}

export const PUBLISH_ACCESS_LOST = 'You can no longer publish to this team link. Your copy and its changes are still here.'

/** Returns the URL Copy link puts on the clipboard, falling back to the team link when a sheet has no public link. */
export function shareCopyUrl(sheet: Pick<ShareSheet, 'mode' | 'link' | 'team'>): string | null {
  if (sheet.mode === 'team') return sheet.team?.url ?? null
  return sheet.link?.url ?? sheet.team?.url ?? null
}

/** Returns the pre-publish reader draft only for a newly created named team link. */
export function pendingReaderDraft(sheet: Pick<ShareSheet, 'madeTeamHere' | 'teamAudience' | 'readerEmails'>): string | undefined {
  return sheet.madeTeamHere && sheet.teamAudience === 'named' ? sheet.readerEmails : undefined
}

/** Describes only the access the service has confirmed for this link. */
export function whoCanOpen(audience?: Audience): string {
  if (audience === 'named') return 'Only the owner, accepted publishers and named readers can open this link.'
  if (audience === 'workspace') return 'Everyone in your Workspace can open this link.'
  return 'We couldn’t check who can open this link.'
}
