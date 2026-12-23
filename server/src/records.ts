/*
 * The shape of an owned or team link. This file has no Google imports: the share service's `service.ts` is type-checked
 * with the app, which never installs the Firestore library. `shareRecords.ts` is the implementation against Firestore.
 */

import type { DirectoryEntry } from '../../src/io/directoryEntry.ts'
import type { AccessChange } from '../../src/io/linkAccess.ts'
import type { AccessOutcome } from './accessRules.ts'

export type ShareMode = 'link' | 'team'

/** Where a team link's published version changed, so a notice can open right at the block. */
export type Landing = { diagram: string; block?: string }

/** Someone named by address, with who named them and when. `uid` is the account that accepted: from then on the address gives nothing. */
export type NamedPerson = { email: string; uid?: string; by: string; since: string }

/** Who may publish to a team link besides its owner, who is offered the ownership, and the last changes, oldest first. */
export type AccessState = { publishers: NamedPerson[]; offer?: NamedPerson; changes: AccessChange[] }

export type ShareRecord = {
  /** The document id, so My links can open, update or stop a share. */
  id: string
  ownerUid: string
  mode: ShareMode
  title: string
  /** The maker's own Workspace domain. Only set for `team`. */
  teamDomain?: string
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
  /** Who may publish besides the owner, for `team` shares. Read only: `changeAccess` changes it, and a publish keeps it. */
  access?: AccessState
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
}

/** One published version of a team link, kept at `shares/{id}/versions/{n}`. */
export type TeamVersion = { n: number; diagramJson: string; note: string; summary: string; landing?: Landing; publishedAt: Date; publishedBy: string; expiresAt: Date }

/** The record of one publish, with the account and address that published it. */
export type TeamPublish = Omit<ShareRecord, 'id'> & { publishedBy: string; publisherUid: string }

/** One person watching a team link, kept at `shares/{id}/watchers/{uid}`. */
export type Watcher = { uid: string; email: string; since: Date; lastSeenVersion: number; /** When their link stopped working as they watched it: the doc goes with the link. */ expiresAt: Date }

/** One chat channel a team link is told on, kept at `shares/{id}/hooks/{n}`. The url stays here; no answer gives it back. */
export type Hook = { n: number; url: string; failures: number; disabled: boolean; createdAt: Date; /** When its link stopped working as it was added: the doc goes with the link. */ expiresAt: Date }

/** What My links needs: names, titles, times and modes — never the diagram body. */
export type ShareSummary = Pick<ShareRecord, 'id' | 'ownerUid' | 'mode' | 'title' | 'teamDomain' | 'days' | 'createdAt' | 'updatedAt' | 'expiresAt'>

/** What the directory reads of a listed link: never the diagram, its note or its owner. */
export type ListedShare = Pick<ShareRecord, 'id' | 'mode' | 'title' | 'teamDomain' | 'publishedAt' | 'expiresAt'> & { version: number; entry: DirectoryEntry }

/** What tells one link from another made later under the same id. */
export type LinkIdentity = Pick<ShareRecord, 'mode' | 'ownerUid' | 'teamDomain' | 'createdAt'>

export type ShareStore = {
  get(id: string): Promise<ShareRecord | null>
  put(id: string, record: Omit<ShareRecord, 'id'>): Promise<void>
  delete(id: string): Promise<void>
  /** Every share this owner made, soonest to expire first. No diagram bodies. */
  listFor(ownerUid: string): Promise<ShareSummary[]>
  /** Every published version of a team link, oldest first. */
  versions(id: string): Promise<TeamVersion[]>
  /**
   * One publish, all at once: the link doc, the version doc beside it, and the one version that has fallen below the
   * `keep` line — or none. `'stale'` where the link was no longer standing on `previousN` when the transaction ran:
   * another publish got there first, and this one must come back as 409 rather than overwrite it. The same goes for a
   * link that was stopped and made again under this id. `baseline` is the first version of a link made before
   * versions were kept. `'refused'` where the publisher may not publish to the link any more.
   */
  publishVersion(id: string, record: TeamPublish, previousN: number | null, keep: number, baseline?: TeamVersion): Promise<'ok' | 'stale' | 'refused'>
  /** Changes who may publish to a link and who owns it, on the link as it is in the transaction. Returns `'gone'` when it has stopped or is another one under the same id. */
  changeAccess(id: string, link: LinkIdentity, change: (link: ShareRecord) => AccessOutcome): Promise<AccessOutcome | 'gone'>
  /**
   * Lists a team link in the directory of its Workspace, which holds `limit` live links at most. Returns `'gone'` when
   * the link has stopped, or is another one made under the same id since it was read. A publish keeps
   * the listing as it stands when the publish lands.
   */
  list(id: string, link: LinkIdentity, limit: number, at: Date): Promise<'ok' | 'full' | 'gone'>
  /** Takes a team link out of the directory. Does nothing when the link is gone, or is another one made under the same id since it was read. */
  unlist(id: string, link: LinkIdentity): Promise<void>
  /** Every link listed in a Workspace, expired ones included until they are deleted. Searches at the same time share one read. */
  listedIn(domain: string): Promise<ListedShare[]>
  /** Removes a team link and its whole version history. Team links stop through this, never plain `delete`. */
  deleteTeam(id: string): Promise<void>
  /**
   * Changes one doc under a link in one read-and-write, only where it is still there: `false` says it was gone, and
   * nothing is written — bookkeeping that lands after a removal must not bring the doc back.
   */
  adjustIfKept(at: { name: string; sub: string; doc: string }, apply: (data: Record<string, unknown>) => Record<string, unknown>): Promise<boolean>
  /** Every person watching a team link. */
  watchers(id: string): Promise<Watcher[]>
  /** One person starts watching a link, or watches again without their first `since` being lost. */
  watch(id: string, watcher: Watcher): Promise<void>
  /** One person stops watching. */
  unwatch(id: string, uid: string): Promise<void>
  /** The watcher has opened the link up to this version. Nothing happens for someone who does not watch. */
  setLastSeen(id: string, uid: string, version: number): Promise<void>
  /** Every link this person watches, each named by its share's id. */
  watchingFor(uid: string): Promise<{ id: string; watcher: Watcher }[]>
  /** Every chat channel of a team link, in the order they were added. */
  hooks(id: string): Promise<Hook[]>
  /** Adds one chat channel, or rewrites the one with this number. */
  putHook(id: string, hook: Hook): Promise<void>
  /** Takes one chat channel away, and says nothing where it was already gone. */
  deleteHook(id: string, n: number): Promise<void>
}
