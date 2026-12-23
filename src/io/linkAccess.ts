/*
 * Who may do what with a team link, as the share service answers it and the app asks for it. Types only, so the
 * service's image does not need this file.
 */

/** A person's part in a team link. An invited person has not accepted yet, and has a reader's rights until then. */
export type LinkPart = 'owner' | 'publisher' | 'invited' | 'reader'

export type AccessChangeKind = 'invited' | 'removed' | 'accepted' | 'declined' | 'left' | 'offered' | 'withdrawn' | 'refused-offer' | 'took-over'

/** One change of who may do what. `who` is the person it was about, when that is not the one who made it. */
export type AccessChange = { at: string; by: string; kind: AccessChangeKind; who?: string }

export type LinkAccess = {
  part: LinkPart
  /** Who invited the person asking, while that invitation is open. */
  invitedBy?: string
  /** Who offers the ownership to the person asking, while that offer is open. */
  offeredBy?: string
  /** What only the owner is told. */
  owned?: {
    publishers: { email: string; accepted: boolean }[]
    offeredTo?: string
    changes: AccessChange[]
  }
}

/** What can be asked of a link's access. The first four are the owner's, and the rest are for the person they are about. */
export type AccessRequest =
  | { action: 'invite'; email: string }
  | { action: 'remove'; email: string }
  | { action: 'offer'; email: string }
  | { action: 'withdraw' }
  | { action: 'accept-invitation' }
  | { action: 'decline-invitation' }
  | { action: 'leave' }
  | { action: 'accept-ownership' }
  | { action: 'decline-ownership' }
