/*
 * The shape of an owned or team link. This file has no Google imports: the share service's `service.ts` is type-checked
 * with the app, which never installs the Firestore library. `shareRecords.ts` is the implementation against Firestore.
 */

import type { DirectoryEntry } from '../../src/io/directoryEntry.ts'
import type { AccessChange, Audience, ReaderRole } from '../../src/io/linkAccess.ts'
import type { FeedbackReceipt, FeedbackRequest, LinkFeedback } from '../../src/io/linkFeedback.ts'
import type { Notice, NoticesRead } from '../../src/io/linkNotices.ts'
import type { LinkReview, ReviewReceipt, ReviewRequest } from '../../src/io/linkReview.ts'
import type { AccessOutcome, Person } from './accessRules.ts'
import type { SlackInstall } from './slackProvider.ts'
import type { SlackInstallation, SlackNoticeRequest, SlackPending } from './slackRules.ts'
import type { StoredTeamsBinding, TeamsPendingBind, TeamsPendingConnect } from './teamsReviewAuth.ts'
import type { TeamsInstallationLifecycle, TeamsNoticeClaimStore, TeamsPreSendGuard } from './teamsReviewDelivery.ts'
import type { TeamsInstallation } from './teamsReviewRules.ts'

export type ShareMode = 'link' | 'team'

/** Where a team link's published version changed, so a notice can open right at the block. */
export type Landing = { diagram: string; block?: string }

/** Someone named by address, with who named them and when. `uid` is the account that accepted: from then on the address gives nothing. */
export type NamedPerson = { external?: true; email: string; uid?: string; by: string; since: string }

/** Who may read or publish to a team link besides its owner, who is offered the ownership, and the last changes, oldest first. */
export type AccessState = { audience: Audience; readers: (NamedPerson & { role?: ReaderRole })[]; publishers: NamedPerson[]; offer?: NamedPerson; changes: AccessChange[]; /** Another text after every change of access. Missing on links nobody has changed since it was added. */ revision?: string }

export type ShareRecord = {
  /** The document id, so My links can open, update or stop a share. */
  id: string
  ownerUid: string
  mode: ShareMode
  title: string
  /** The maker's own Workspace domain. Only set for `team`. */
  teamDomain?: string
  /** A team link with no domain and a permanently named audience. */
  personalTeam?: true
  /** 30, 90 or 365 days. Anonymous links use the service's `SHARE_DAYS` instead. */
  days?: number
  /** Digest of the edit word, for `link` shares that the browser can still replace or stop. */
  wordDigest?: string
  /** The sealed object in Cloud Storage, for `link` shares. */
  blobName?: string
  /** The diagram as one JSON string, for `team` shares. The server can read it; that is the point of the mode. */
  diagramJson?: string
  /** The number of the newest published version, for `team` shares. Its body is kept at `versions/{n}` under the link. */
  version?: number
  /** The note the newest published version carried, for `team` shares. */
  note?: string
  /** What changed in the newest published version, for `team` shares. */
  summary?: string
  /** Where the newest published version changed, for `team` shares. */
  landing?: Landing
  /** When the newest version was published, for `team` shares. */
  publishedAt?: Date
  /** The Workspace whose directory lists this link. Left out when it is unlisted. Read only: `list` and `unlist` change it. */
  listedDomain?: string
  listingId?: string
  /** Server-only diagram index to generation map for owner-enabled MCP access on this publication. */
  mcpReaders?: string
  /** Missing on older links. A null value means the stored access cannot be read and grants nothing. */
  access?: AccessState | null
  /** The link's Slack installation, one JSON string like `access`. Missing where none was connected; null where it cannot be read, which tells nobody. */
  slack?: SlackInstallation | null
  /** The link's single-tenant Teams bot installation, one JSON string like `slack`. Missing where none was connected; null where unreadable. */
  teams?: TeamsInstallation | null
  /** Monotonic ownership-transfer counter used to invalidate prior Teams installations. Defaults to 0. */
  ownershipEpoch?: number
  /** Monotonic Teams installation sequence counter ensuring reinstalls strictly advance `installationGeneration`. */
  teamsInstallSeq?: number
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
}

/** One published version of a team link, kept at `shares/{id}/versions/{n}`. */
export type TeamVersion = { n: number; diagramJson: string; note: string; summary: string; landing?: Landing; publishedAt: Date; publishedBy: string; expiresAt: Date }

/** The record of one publish, with the account and address that published it. */
export type TeamPublish = Omit<ShareRecord, 'id'> & { publishedBy: string; publisherUid: string }

/** One person watching a team link, kept at `shares/{id}/watchers/{uid}`: their account, never an address. */
export type Watcher = { uid: string; since: Date; lastSeenVersion: number; /** When their link stopped working as they watched it: the doc goes with the link. */ expiresAt: Date }

/** One chat channel a team link is told on, kept at `shares/{id}/hooks/{n}`. The url stays here; no answer gives it back. */
export type Hook = { n: number; url: string; failures: number; disabled: boolean; createdAt: Date; /** When its link stopped working as it was added: the doc goes with the link. */ expiresAt: Date }

/** What My links needs: names, titles, times and modes — never the diagram body. */
export type ShareSummary = Pick<ShareRecord, 'id' | 'ownerUid' | 'access' | 'mode' | 'title' | 'personalTeam' | 'teamDomain' | 'days' | 'createdAt' | 'updatedAt' | 'expiresAt'>

/** What the directory reads of a listed link: the entry and enough information to check access. */
export type ListedShare = Pick<ShareRecord, 'id' | 'ownerUid' | 'access' | 'createdAt' | 'mode' | 'title' | 'personalTeam' | 'teamDomain' | 'publishedAt' | 'expiresAt'> & { version: number; entry: DirectoryEntry; mcpPolicyRevision?: string }

/** A listed link that points at another one, with the team its directory entry names. */
export type Dependant = Pick<ShareRecord, 'id' | 'ownerUid' | 'access' | 'createdAt' | 'mode' | 'title' | 'personalTeam' | 'teamDomain' | 'version' | 'publishedAt' | 'expiresAt' | 'listedDomain'> & { team: string }

/** What tells one link from another made later under the same id. */
export type LinkIdentity = Pick<ShareRecord, 'mode' | 'ownerUid' | 'personalTeam' | 'teamDomain' | 'createdAt'>

type LinkMade = Pick<LinkIdentity, 'createdAt'>

/** One link a person watches, with the time the link was made. That time is missing for a watcher kept before it was written. */
export type Watching = { id: string; watcher: Watcher; linkMadeAt?: Date }

/** Result of a change only the owner may make: `'gone'` when the link has stopped, `'refused'` when it has another owner now. */
export type OwnerWrite = 'ok' | 'gone' | 'refused'

export type TaskSummary = { version: number; owner: string; due: string }
export type FeedbackResult = { tasks: (TaskSummary & { thread: string })[] } | LinkFeedback | FeedbackReceipt | { error: 'feedback-target' | 'feedback-missing' | 'feedback-role' | 'feedback-stale' | 'threads-full' | 'replies-full' }

/** Result of a review read or change: the state of the link's reviews, the receipt of a change, or why it was refused. */
export type ReviewResult = LinkReview | ReviewReceipt | { error: 'review-missing' | 'review-role' | 'review-exists' | 'reviewers' | 'reviews-full' }

/** A notice to one reviewer that was claimed for sending: the token to send with, and everything the claim is keyed by. */
export type SlackClaim = { previewJson?: string; claimId: string; slackId: string; grantId?: string; token: string; teamId: string; email: string; generation: number; linkMadeAt: string; version: number }
/** Why nothing is sent. `slack-duplicate` says what became of the earlier notice to this assignment, which is not sent again. */
export type SlackRefusal =
  | { error: 'review-role' | 'review-missing' | 'slack-none' | 'slack-scope' | 'reviewer-gone' | 'reviewer-decided' | 'reviewer-shut-out' }
  | { error: 'slack-duplicate'; state: 'sent' | 'uncertain' | 'sending'; at: string }
/** How a claimed notice ended, as the review document keeps it. */
export type SlackSettlement = { recipient?: string; state: 'sent' | 'failed' | 'uncertain' | 'revoked'; ts?: string }

export type ShareStore = {
  slackWorkspaces?: import('./slackWorkspaces.ts').SlackWorkspaces
  /** `tellPeople` adds a new message to the notices of the people it is for. */
  feedback(link: ShareRecord, person: Person, asked?: FeedbackRequest | 'tasks', tellPeople?: boolean): Promise<FeedbackResult | false>
  /**
   * The newest 50 threads that wait for this account, on the links `mayOpen` lets it read. It asks once for each link, before
   * it reads any thread of that link. Entries whose link or thread has ended are deleted.
   */
  noticesFor(uid: string, mayOpen: (link: ShareSummary) => Promise<boolean>): Promise<Notice[]>
  /** Removes the threads this person has read. One with more messages than they were shown stays. */
  markNoticesRead(uid: string, read: NoticesRead): Promise<void>
  /**
   * Reads the reviews of a link, or makes the one change `asked` names. Called only after the caller was let in: the link is read
   * again in the transaction, so a link that stopped, was made again under its id, or closed to the caller since answers `false`.
   */
  review(link: ShareRecord, person: Person, asked?: ReviewRequest): Promise<ReviewResult | false>
  /** The versions, on any link, that still wait for a decision by this address. It says nothing about whether they may open the link now. */
  reviewsWaitingFor(address: string): Promise<{ id: string; version: number; askedAt: string }[]>
  get(id: string, fields?: 'summary'): Promise<ShareRecord | null>
  put(id: string, record: Omit<ShareRecord, 'id'>): Promise<void>
  delete(id: string): Promise<void>
  /** Every share this owner made, soonest to expire first. No diagram bodies. */
  listFor(ownerUid: string): Promise<ShareSummary[]>
  /** Every published version of this link, oldest first. One left by an earlier link with the same id is not among them. */
  versions(id: string, link: LinkMade): Promise<TeamVersion[]>
  /**
   * One publish, all at once: the link doc, the version doc beside it, and the one version that has fallen below the
   * `keep` line — or none. `'stale'` where the link was no longer standing on `previousN` when the transaction ran:
   * another publish got there first, and this one must come back as 409 rather than overwrite it. The same goes for a
   * link that was stopped and made again under this id. `baseline` is the first version of a link made before
   * versions were kept. `'refused'` where the publisher may no longer publish, `'gone'` where the link has stopped since, and
   * `'audience'` where the link is for other people than `expectedAudience`, which the publisher was shown. A 'quiet' publish must never send a chat message.
   * `recordDependencies` keeps, for a listed link, which systems its blocks point at.
   */
  publishVersion(id: string, record: TeamPublish, previousN: number | null, keep: number, baseline?: TeamVersion, expectedAudience?: Audience, recordDependencies?: boolean): Promise<'ok' | 'quiet' | 'stale' | 'refused' | 'gone' | 'audience'>
  /**
   * Settles whether a first publish whose answer was lost made a link. Returns `'made'` when this person owns a link under
   * the id. Otherwise returns `'not-made'`, and a first publish of theirs that arrives later is refused.
   */
  cancelFirstPublish(id: string, uid: string): Promise<'made' | 'not-made'>
  /** Changes who may read or publish to a link and who owns it, on the link as it is in the transaction. Returns `'gone'` when it has stopped or is another one under the same id. */
  changeAccess(id: string, link: LinkIdentity, change: (link: ShareRecord) => AccessOutcome): Promise<AccessOutcome | 'gone'>
  /**
   * Lists a team link in the directory of its Workspace, which holds `limit` live links at most. Returns `'gone'` when
   * the link has stopped, or is another one made under the same id since it was read. A publish keeps
   * the listing as it stands when the publish lands.
   */
  list(id: string, link: LinkIdentity, limit: number, at: Date, recordDependencies?: boolean): Promise<'ok' | 'full' | 'gone'>
  /** Takes a team link out of the directory, if this person still owns it. Returns `'ok'` too where it was not listed. */
  unlist(id: string, link: LinkIdentity): Promise<OwnerWrite>
  /** Every link listed in a Workspace, expired ones included until they are deleted. Searches at the same time share one read. */
  listedIn(domain: string): Promise<ListedShare[]>
  /** Every live link listed in a Workspace whose published version points at the link `id`. */
  dependantsOf(id: string, domain: string): Promise<Dependant[]>
  /** Removes a team link with its versions, watchers and channels, if this person still owns it. Team links stop through this, never plain `delete`. */
  deleteTeam(id: string, link: LinkIdentity): Promise<OwnerWrite>
  /**
   * Changes one doc under a link in one read-and-write, only where it is still there: `false` says it was gone, and
   * nothing is written — bookkeeping that lands after a removal must not bring the doc back.
   */
  adjustIfKept(at: { name: string; sub: string; doc: string }, apply: (data: Record<string, unknown>) => Record<string, unknown>): Promise<boolean>
  /** Every person watching a team link. */
  watchers(id: string): Promise<Watcher[]>
  /** One person starts watching a link, or watches again without their first `since` being lost. Does nothing when the link has stopped. */
  watch(id: string, link: LinkIdentity, watcher: Watcher): Promise<boolean>
  /** One person stops watching. */
  unwatch(id: string, uid: string, link: LinkIdentity): Promise<boolean>
  /** The watcher has opened the link up to this version. Nothing happens for someone who does not watch. */
  setLastSeen(id: string, uid: string, version: number, link: LinkIdentity): Promise<boolean>
  /** Every link this person watches, each named by its share's id. The link there now can be a later one: `belongsTo` tells. */
  watchingFor(uid: string): Promise<Watching[]>
  /** Every chat channel of this link, in the order they were added. */
  hooks(id: string, link: LinkMade): Promise<Hook[]>
  /** Adds one chat channel, or rewrites the one with this number, if the link still has this owner. */
  putHook(id: string, link: LinkIdentity, hook: Hook): Promise<OwnerWrite | 'restricted'>
  /** Takes one chat channel away, if the link still has this owner. Returns `'ok'` too where it was already gone. */
  deleteHook(id: string, link: LinkIdentity, n: number): Promise<OwnerWrite>
  /** Whether a connect is waiting on this link with this state, started by its owner within the last ten minutes. */
  pendingSlackConnect(id: string, state: string, now: Date): Promise<{ by: string; redirect: string } | null>
  /** Remembers the one-time state of a connect on the link, bound to this owner. Owner only. */
  beginSlackConnect(id: string, link: LinkIdentity, pending: SlackPending): Promise<OwnerWrite>
  /**
   * Atomically claims a waiting connect before Slack's code is spent, so concurrent or replayed finishes exchange nothing.
   * Returns `'gone'` where the link stopped or changed, `'refused'` where the state is wrong, already claimed, or run out.
   */
  claimSlackPending(id: string, link: LinkIdentity, state: string, by: string, now: Date): Promise<{ redirect: string; finishId: string; expectedTeamId?: string } | 'gone' | 'refused'>
  /** Clears a claimed connect only where its `finishId` still stands, so a refused finish spends the state without disturbing a newer connect. */
  clearSlackPending(id: string, link: LinkIdentity, finishId: string): Promise<void>
  /**
   * Writes the installation of a connect the owner has finished, where the claimed state is still waiting on this link, installed by the
   * owner who asked and who still owns it. `'refused'` where it is another, or has run out.
   */
  finishSlackConnect(id: string, link: LinkIdentity, state: string, finishId: string, installation: SlackInstall, by: string, now: Date): Promise<OwnerWrite | 'slack-conflict' | 'slack-expired'>
  /** Forgets the installation and any connect waiting. Owner only. */
  clearSlack(id: string, link: LinkIdentity): Promise<OwnerWrite>
  /**
   * Claims the right to tell one reviewer of one version in Slack, on the link as it is in the transaction, or says why not. The claim is
   * kept before anything is sent, so a retry never posts twice for one assignment. Returns false where the caller may no longer open the link.
   */
  claimSlackNotice(link: ShareRecord, sender: Person, asked: SlackNoticeRequest): Promise<SlackClaim | SlackRefusal | false>
  /**
   * Whether the claim is still the one waiting and everything it was granted on still stands, read again in a transaction: the link, its
   * owner, the installation, the review, the reviewer's place, decision and access, and the sender's right to publish. Asked
   * immediately before a message is posted, since a lookup in Slack can take a moment and the link can change meanwhile.
   */
  recheckSlackNotice(link: ShareRecord, sender: Person, asked: SlackNoticeRequest, claim: SlackClaim): Promise<boolean>
  /** Records how a claimed notice ended, only where that exact claim, installation, workspace and assignment generation are still waiting. */
  settleSlackNotice(id: string, link: Pick<LinkIdentity, 'createdAt'>, version: number, email: string, claim: Pick<SlackClaim, 'claimId' | 'slackId' | 'teamId' | 'generation'>, outcome: SlackSettlement): Promise<void>
  /** Marks the installation the claim was made under as no longer working, as Slack said, and no later one. */
  revokeSlack(id: string, link: LinkIdentity, slackId: string, teamId: string): Promise<void>
  /** Whether a Teams connect or self-bind state is waiting on this link within its 10-minute window. */
  pendingTeamsCallback(id: string, state: string, purpose: 'connect' | 'bind', now: Date): Promise<{ by: string; redirect: string } | null>
  /** Remembers the one-time PKCE connect state on the link, bound to the current owner. */
  beginTeamsConnect(id: string, link: LinkIdentity, pending: TeamsPendingConnect): Promise<OwnerWrite>
  /** Atomically claims a waiting Teams connect before exchanging the OAuth code. */
  claimTeamsPending(id: string, link: LinkIdentity, state: string, by: string, now: Date): Promise<{ redirect: string; finishId: string; tenantId: string; nonce: string; codeVerifier: string; expectedTenantId?: string } | 'gone' | 'refused'>
  /** Clears a claimed Teams connect only where its `finishId` still stands. */
  clearTeamsPending(id: string, link: LinkIdentity, finishId: string): Promise<void>
  /** Completes a Teams connect, bumping `teamsInstallSeq` and binding the owner's verified Entra OID. */
  finishTeamsConnect(id: string, link: LinkIdentity, state: string, finishId: string, install: { tenantId: string; botAppId: string; botId: string; serviceUrl: string; ownerEmail: string; ownerEntraObjectId: string; teamsUserId?: string }, by: string, now: Date): Promise<OwnerWrite | 'refused' | { installation: TeamsInstallation }>
  /** Disconnects Teams, clears pending handshakes and bindings, and preserves `teamsInstallSeq`. Owner only. */
  disconnectTeams(id: string, link: LinkIdentity): Promise<OwnerWrite>
  /** Starts a reader self-binding handshake pinned to the active installation generation and tenant. */
  beginTeamsBind(link: ShareRecord, person: Person, pending: TeamsPendingBind): Promise<'ok' | 'gone' | 'refused' | 'inactive'>
  /** Atomically claims a waiting self-binding handshake before exchanging the OAuth code. */
  claimTeamsBindPending(link: ShareRecord, person: Person, state: string, now: Date): Promise<{ redirect: string; finishId: string; tenantId: string; nonce: string; codeVerifier: string; installationId: string; installationGeneration: number } | 'gone' | 'refused'>
  /** Clears a claimed self-binding handshake only where its `finishId` still stands. */
  clearTeamsBindPending(id: string, link: LinkIdentity, uid: string, finishId: string): Promise<void>
  /** Persists a verified per-link Entra OID binding for the signed-in reader. */
  finishTeamsBind(link: ShareRecord, person: Person, state: string, finishId: string, verified: { tenantId: string; entraObjectId: string; teamsUserId?: string }, now: Date): Promise<'ok' | 'refused'>
  /** Removes one user's Teams binding (self or owner). */
  clearTeamsBinding(id: string, link: LinkIdentity, callerUid: string, targetUid: string): Promise<'ok' | 'gone' | 'refused'>
  /** Reads a verified binding matching the link's active installation generation and tenant. */
  teamsBindingFor(link: ShareRecord, uid: string): Promise<StoredTeamsBinding | null>
  /** Reads the initial Teams notification context before directory lookup. */
  teamsNotifyContext(link: ShareRecord, sender: Person, asked: { linkMadeAt: string; version: number; reviewer: string }): Promise<{ installation: TeamsInstallation; ownershipEpoch: number; recipientUid: string; binding: StoredTeamsBinding; assignmentGeneration: number } | { error: string } | false>
  /** Builds transactional claim store, mandatory pre-send guard, and generation-scoped revocation lifecycle. */
  teamsDeliveryDeps(link: LinkIdentity, asked: { linkMadeAt: string; version: number; reviewer: string }): { claimStore: TeamsNoticeClaimStore; preSendGuard: TeamsPreSendGuard; lifecycle: TeamsInstallationLifecycle }
}
