/*
 * Who may do what with a team link, as the share service answers it and the app asks for it. Types only, so the
 * service's image does not need this file.
 */

/** A person's part in a team link. An invitation alone gives no right to read. */
export type LinkPart = 'owner' | 'publisher' | 'invited' | 'reader'

export type ReaderRole = 'viewer' | 'commenter'

export type Audience = 'workspace' | 'named'

export type AccessChangeKind = 'invited' | 'removed' | 'accepted' | 'declined' | 'left' | 'offered' | 'withdrawn' | 'refused-offer' | 'took-over' | 'named-reader' | 'removed-reader' | 'restricted' | 'opened'

/** One change of who may do what. `who` is the person it was about, when that is not the one who made it. */
export type AccessChange = { at: string; by: string; kind: AccessChangeKind; who?: string; fromRole?: ReaderRole; role?: ReaderRole }

export type LinkAccess = {
  part: LinkPart
  /** Changes with every change of access. Missing from a service older than it. */
  revision?: string
  /** For teammates. The owner receives this with the reader list in owned. */
  audience?: Audience
  /** Who invited the person asking, while that invitation is open. */
  invitedBy?: string
  /** Who offers the ownership to the person asking, while that offer is open. */
  offeredBy?: string
  /** What only the owner is told. */
  owned?: {
    personalTeam?: true
    audience: Audience
    readers: { email: string; bound: boolean; role?: ReaderRole; external?: true }[]
    publishers: { email: string; accepted: boolean }[]
    offeredTo?: string
    changes: AccessChange[]
  }
}

/**
 * What can be asked of a link's access. The owner manages the audience, invitations and offers. `settle` changes nothing
 * but the revision, so a change asked for on an earlier revision can no longer be made.
 */
export type AccessRequest =
  | { action: 'set-audience'; audience: Audience }
  | { action: 'add-readers'; emails: string[] }
  | { action: 'grant-role' | 'set-role'; email: string; role: ReaderRole }
  | { action: 'add-viewers'; emails: string[] }
  | { action: 'add-reader'; email: string }
  | { action: 'remove-reader'; email: string }
  | { action: 'invite'; email: string }
  | { action: 'remove'; email: string }
  | { action: 'offer'; email: string }
  | { action: 'withdraw' }
  | { action: 'accept-invitation' }
  | { action: 'decline-invitation' }
  | { action: 'leave' }
  | { action: 'accept-ownership' }
  | { action: 'decline-ownership' }
  | { action: 'settle' }

/** What a person can ask for on the screen. */
export type LinkAccessChange = Exclude<AccessRequest, { action: 'settle' }>

/** A change on the access the person was shown. A service older than this form refuses it. */
export type AccessRequestOn = { change: AccessRequest; revision?: string }
