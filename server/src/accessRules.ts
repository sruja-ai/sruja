import type { AccessChange, AccessChangeKind, AccessRequest, LinkAccess, LinkPart } from '../../src/io/linkAccess.ts'
import type { AccessState, NamedPerson, ShareRecord } from './records.ts'

/*
 * The rules of who may change a team link. Nothing here reads or writes: `shareRecords.ts` runs `changeAccess` inside
 * a transaction, on the link as it is at that moment.
 */

const PUBLISHER_LIMIT = 20
const CHANGES_KEPT = 50
/** An invitation or offer nobody answered lapses, since a Workspace can give an address to someone else. */
const OPEN_FOR = 30 * 24 * 60 * 60 * 1000

export type Person = { uid: string; email: string }
type LinkWithAccess = Pick<ShareRecord, 'ownerUid' | 'access'>
export type AccessOutcome = { ok: true; ownerUid: string; access: AccessState } | { ok: false; reason: 'not-allowed' | 'nothing-open' | 'bad-request' | 'full' }

const EMAIL = /^[^\s@<>(),;]{1,64}@[^\s@<>(),;]{1,190}$/
const emailOf = (text: string): string => text.trim().toLowerCase()
const NO_ACCESS: AccessState = { publishers: [], changes: [] }

const isFields = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isNamed = (value: unknown): value is NamedPerson =>
  isFields(value) && typeof value.email === 'string' && EMAIL.test(value.email) && typeof value.by === 'string' && isTime(value.since) && (value.uid === undefined || (typeof value.uid === 'string' && value.uid !== ''))
const isChange = (value: unknown): value is AccessChange => isFields(value) && isTime(value.at) && typeof value.by === 'string' && typeof value.kind === 'string' && (value.who === undefined || typeof value.who === 'string')

/** Reads stored access. An entry that is not whole gives nobody anything, so it is left out. */
export function readAccess(stored: unknown): AccessState {
  const { publishers, offer, changes } = isFields(stored) ? stored : {}
  return {
    publishers: Array.isArray(publishers) ? publishers.filter(isNamed) : [],
    ...(isNamed(offer) ? { offer } : {}),
    changes: Array.isArray(changes) ? changes.filter(isChange) : [],
  }
}

/** Returns the access of a link without the invitations and the offer that have lapsed. */
function currentAccess(link: LinkWithAccess, now: number): AccessState {
  const { publishers, offer, changes } = link.access ?? NO_ACCESS
  const isOpen = (since: string) => now - Date.parse(since) < OPEN_FOR
  return {
    publishers: publishers.filter((one) => one.uid !== undefined || isOpen(one.since)),
    ...(offer !== undefined && isOpen(offer.since) ? { offer } : {}),
    changes,
  }
}

function partOf(link: LinkWithAccess, access: AccessState, person: Person): LinkPart {
  if (person.uid === link.ownerUid) return 'owner'
  if (access.publishers.some((one) => one.uid === person.uid)) return 'publisher'
  return access.publishers.some((one) => isOpenFor(one, person)) ? 'invited' : 'reader'
}

/** An address counts only until its invitation is accepted. From then on the account does. */
const isOpenFor = (one: { email: string; uid?: string }, person: Person): boolean => one.uid === undefined && person.email !== '' && one.email === emailOf(person.email)

/** Whether this account may publish a new version: the owner, or a publisher who has accepted while the link is live. Only its owner can bring back an expired link. */
export const mayPublish = (link: LinkWithAccess & Pick<ShareRecord, 'expiresAt'>, uid: string, now: Date): boolean =>
  uid === link.ownerUid || (link.expiresAt > now && (link.access?.publishers ?? []).some((one) => one.uid === uid))

/** Returns what a person may know about the access of a link: their own part, and everything for the owner. */
export function accessFor(link: LinkWithAccess, person: Person, now: number): LinkAccess {
  const access = currentAccess(link, now)
  const part = partOf(link, access, person)
  const invitation = part === 'invited' ? access.publishers.find((one) => isOpenFor(one, person)) : undefined
  const isOffered = part !== 'owner' && access.offer !== undefined && isOpenFor(access.offer, person)
  return {
    part,
    ...(invitation ? { invitedBy: invitation.by } : {}),
    ...(isOffered ? { offeredBy: access.offer!.by } : {}),
    ...(part === 'owner'
      ? {
          owned: {
            publishers: access.publishers.map((one) => ({ email: one.email, accepted: one.uid !== undefined })),
            ...(access.offer ? { offeredTo: access.offer.email } : {}),
            changes: access.changes.toReversed(),
          },
        }
      : {}),
  }
}

/** Returns the owner and access of a link after a change asked by a person, or why it is refused. */
export function changeAccess(link: LinkWithAccess, person: Person, asked: AccessRequest, now: number): AccessOutcome {
  const access = currentAccess(link, now)
  const part = partOf(link, access, person)
  const self = emailOf(person.email)
  const at = new Date(now).toISOString()
  const refused = (reason: 'not-allowed' | 'nothing-open' | 'bad-request' | 'full'): AccessOutcome => ({ ok: false, reason })
  const changed = (kind: AccessChangeKind, next: Partial<AccessState>, who?: string, ownerUid = link.ownerUid): AccessOutcome => {
    const change: AccessChange = { at, by: self, kind, ...(who === undefined ? {} : { who }) }
    const { offer, ...rest } = { ...access, ...next }
    return { ok: true, ownerUid, access: { ...rest, ...(offer ? { offer } : {}), changes: [...access.changes, change].slice(-CHANGES_KEPT) } }
  }
  const without = (email: string) => access.publishers.filter((one) => one.email !== email)

  if (asked.action === 'invite' || asked.action === 'remove' || asked.action === 'offer' || asked.action === 'withdraw') {
    if (part !== 'owner') return refused('not-allowed')
    if (asked.action === 'withdraw') return access.offer ? changed('withdrawn', { offer: undefined }, access.offer.email) : refused('nothing-open')
    const email = emailOf(asked.email)
    if (!EMAIL.test(email) || (email === self && asked.action !== 'remove')) return refused('bad-request')
    const known = access.publishers.find((one) => one.email === email)
    if (asked.action === 'remove') return known ? changed('removed', { publishers: without(email) }, email) : refused('nothing-open')
    if (asked.action === 'offer') return changed('offered', { offer: { email, by: self, since: at } }, email)
    if (known?.uid !== undefined) return { ok: true, ownerUid: link.ownerUid, access }
    if (!known && access.publishers.length >= PUBLISHER_LIMIT) return refused('full')
    return changed('invited', { publishers: [...without(email), { email, by: self, since: at }] }, email)
  }

  if (asked.action === 'leave') return part === 'publisher' ? changed('left', { publishers: access.publishers.filter((one) => one.uid !== person.uid) }) : refused(part === 'owner' ? 'not-allowed' : 'nothing-open')

  if (asked.action === 'accept-invitation' || asked.action === 'decline-invitation') {
    const invitation = access.publishers.find((one) => isOpenFor(one, person))
    if (part !== 'invited' || !invitation) return refused('nothing-open')
    return asked.action === 'decline-invitation'
      ? changed('declined', { publishers: without(invitation.email) })
      : changed('accepted', { publishers: [...without(invitation.email), { ...invitation, uid: person.uid, since: at }] })
  }

  if (part === 'owner' || !access.offer || !isOpenFor(access.offer, person)) return refused('nothing-open')
  if (asked.action === 'decline-ownership') return changed('refused-offer', { offer: undefined })
  // The new owner needs no entry as a publisher. The earlier one keeps a reader's rights.
  return changed('took-over', { offer: undefined, publishers: access.publishers.filter((one) => one.uid !== person.uid && one.email !== self) }, undefined, person.uid)
}

/**
 * Returns the access of a link after an operator moved it from the owner they were shown to someone whose identity a
 * Workspace administrator confirmed. It leaves no open offer. Refused when the link has another owner by now.
 */
export function moveByOperator(link: LinkWithAccess, shownOwnerUid: string, person: Person, now: number): AccessOutcome {
  if (link.ownerUid !== shownOwnerUid) return { ok: false, reason: 'not-allowed' }
  if (person.uid === link.ownerUid) return { ok: false, reason: 'nothing-open' }
  const email = emailOf(person.email)
  const { publishers, changes } = currentAccess(link, now)
  const change: AccessChange = { at: new Date(now).toISOString(), by: 'operator', kind: 'took-over', who: email }
  return { ok: true, ownerUid: person.uid, access: { publishers: publishers.filter((one) => one.uid !== person.uid && one.email !== email), changes: [...changes, change].slice(-CHANGES_KEPT) } }
}
