import { PUBLISHER_LIMIT, READER_LIMIT } from '../../src/io/shareProtocol.ts'
import type { AccessChange, AccessChangeKind, AccessRequest, AccessRequestOn, Audience, LinkAccess, LinkPart } from '../../src/io/linkAccess.ts'
import type { AccessState, NamedPerson, ShareRecord } from './records.ts'

/*
 * The rules of who may change a team link. Nothing here reads or writes: `shareRecords.ts` runs `changeAccess` inside
 * a transaction, on the link as it is at that moment.
 */

const CHANGES_KEPT = 150
/** An invitation or offer nobody answered lapses, since a Workspace can give an address to someone else. */
const OPEN_FOR = 30 * 24 * 60 * 60 * 1000

export type Person = { actionUntil?: number; actionAuthTime?: number; external?: true; uid: string; email: string }
type LinkWithAccess = Pick<ShareRecord, 'ownerUid' | 'access' | 'teamDomain' | 'personalTeam'>
export type AccessOutcome = { ok: true; ownerUid: string; access: AccessState } | { ok: false; reason: 'not-allowed' | 'nothing-open' | 'bad-request' | 'full' | 'readers-full' | 'changed' }

const EMAIL = /^[^\s@<>(),;]{1,64}@[^\s@<>(),;]{1,190}$/
const emailOf = (text: string): string => text.trim().toLowerCase()
/** Whether a text is shaped like an address this service names a person by. */
export const isAddress = (text: string): boolean => EMAIL.test(text)
const validReader = (email: string, self: string, link: LinkWithAccess) =>
  EMAIL.test(email) && email !== self && (link.personalTeam === true || email.split('@')[1] === link.teamDomain)
const NO_ACCESS: AccessState = { audience: 'workspace', readers: [], publishers: [], changes: [] }

/** Gives a new Workspace link an access revision distinct from any earlier link under the same ID. */
export const initialWorkspaceAccess = (): AccessState => ({ ...NO_ACCESS, revision: crypto.randomUUID() })

const isFields = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isNamed = (value: unknown): value is NamedPerson =>
  isFields(value) && typeof value.email === 'string' && EMAIL.test(value.email) && typeof value.by === 'string' && isTime(value.since) && (value.uid === undefined || (typeof value.uid === 'string' && value.uid !== ''))
const isChange = (value: unknown): value is AccessChange => isFields(value) && isTime(value.at) && typeof value.by === 'string' && typeof value.kind === 'string' && (value.who === undefined || typeof value.who === 'string')

/** Only the old publisher format (neither audience nor readers) defaults to the Workspace. */
export function readAccess(stored: unknown): AccessState | null {
  if (!isFields(stored)) return null
  const { publishers, offer, changes, audience, readers, revision } = stored
  if (!Array.isArray(publishers) || !Array.isArray(changes)) return null
  const previous = {
    publishers: publishers.filter(isNamed),
    ...(isNamed(offer) ? { offer } : {}),
    changes: changes.filter(isChange),
    ...(typeof revision === 'string' ? { revision } : {}),
  }
  if (audience === undefined && readers === undefined) return { ...previous, audience: 'workspace', readers: [] }
  if (audience !== 'workspace' && audience !== 'named') return null
  if (!Array.isArray(readers) || readers.length > READER_LIMIT || !readers.every(one => isNamed(one) &&
    (!('role' in one) || one.role === 'viewer' || one.role === 'commenter'))) return null
  return { ...previous, audience, readers }
}

/** Returns the access of a link without the invitations and the offer that have lapsed. */
function currentAccess(link: LinkWithAccess, now: number): AccessState {
  const { audience, readers, publishers, offer, changes, revision } = link.access ?? NO_ACCESS
  const isOpen = (since: string) => now - Date.parse(since) < OPEN_FOR
  return {
    audience, readers,
    publishers: publishers.filter((one) => one.uid !== undefined || isOpen(one.since)),
    ...(offer !== undefined && isOpen(offer.since) ? { offer } : {}),
    changes,
    ...(revision === undefined ? {} : { revision }),
  }
}

/** Names the access as it stands. A link from before revisions is told by its last change. */
const revisionOf = ({ revision, changes }: AccessState): string => revision ?? `${changes.length}:${changes.at(-1)?.at ?? ''}`

/**
 * Returns the changes to keep after one more. The last time the link was opened to the Workspace stays among them, since
 * `isAudienceShown` goes by it.
 */
function changesWith(changes: readonly AccessChange[], change: AccessChange): AccessChange[] {
  const all = [...changes, change]
  const kept = all.slice(-CHANGES_KEPT)
  const opened = all.findLast((one) => one.kind === 'opened')
  return opened === undefined || kept.includes(opened) ? kept : [opened, ...kept.slice(1)]
}

function partOf(link: LinkWithAccess, access: AccessState, person: Person): LinkPart {
  if (person.uid === link.ownerUid) return 'owner'
  if (access.publishers.some((one) => one.uid === person.uid)) return 'publisher'
  return access.publishers.some((one) => isOpenFor(one, person)) ? 'invited' : 'reader'
}

/** An address counts only until its invitation is accepted. From then on the account does. */
const isOpenFor = (one: { email: string; uid?: string }, person: Person): boolean => one.uid === undefined && person.email !== '' && one.email === emailOf(person.email)

/** Whether a place belongs to another person. A place an account holds stays that account's when a Workspace gives its address to someone else. */
const isSomeoneElse = (one: { email: string; uid?: string }, person: Person): boolean => one.uid !== person.uid && !isOpenFor(one, person)

/** A missing access field predates audiences. Unreadable access never opens a link. */
export const workspaceWide = (link: LinkWithAccess): boolean => link.access === undefined || link.access?.audience === 'workspace'

/**
 * Whether a publisher was shown the audience the link has now. A page from before audiences were sent names none, which is
 * taken only where the link was never opened up: until then nobody can get the update who could not before.
 */
export function isAudienceShown(link: LinkWithAccess, shown: Audience | undefined): boolean {
  if (shown !== undefined) return workspaceWide(link) === (shown === 'workspace')
  return !workspaceWide(link) || !link.access?.changes.some((one) => one.kind === 'opened')
}

/** The account must already be signed in to this Workspace. A pending address must be bound before it can grant a read. */
export function mayRead(link: LinkWithAccess, uid: string): boolean {
  if (workspaceWide(link)) return true
  const access = link.access
  return access?.audience === 'named' && (uid === link.ownerUid || access.publishers.some((one) => one.uid === uid) || access.readers.some((one) => one.uid === uid))
}

// Legacy readers and the general Workspace audience could already discuss. Explicit
// grants follow the bound account, even if an address is subsequently reassigned.
export function mayComment(link: LinkWithAccess, person: Person): boolean {
  const { uid } = person
  if (!mayRead(link, uid)) return false
  if (link.ownerUid === uid || link.access?.publishers.some(person => person.uid === uid)) return true
  // A request admitted before the grant may reach the transaction before first-use binding.
  const grants = link.access?.readers.filter(one => one.uid === uid || isOpenFor(one, person)) ?? []
  return grants.length ? grants.every(person => person.role !== 'viewer') : workspaceWide(link)
}

export const needsBinding = (link: LinkWithAccess, person: Person): boolean => link.access?.readers.some((one) => isOpenFor(one, person)) ?? false

/** Changes that only the owner can make, so `by` was the owner's address at the time. */
const OWNER_CHANGES: readonly AccessChangeKind[] = ['restricted', 'opened', 'named-reader', 'removed-reader', 'invited', 'removed', 'offered', 'withdrawn']

/**
 * The owner's address as of the last change of access that tells it, or undefined where none does. The link keeps the
 * owner's account only. A restricted link always tells it: restricting one is such a change, and so is the invitation or
 * offer that every change by someone else answers.
 */
export function ownerAddress(access: AccessState): string | undefined {
  const change = access.changes.findLast((one) => one.kind === 'took-over' || OWNER_CHANGES.includes(one.kind))
  return change?.kind === 'took-over' && change.by === 'operator' ? change.who : change?.by
}

/**
 * Whether the person holding an address can open the link, for naming them before they have signed in. On an open link
 * every address of its Workspace can. On a restricted one the owner, a named reader, or a publisher who has accepted, can.
 */
export function mayReadAddress(link: LinkWithAccess, address: string): boolean {
  const email = emailOf(address)
  if (workspaceWide(link)) return email.split('@')[1] === link.teamDomain
  const access = link.access
  return access?.audience === 'named' && (ownerAddress(access) === email || access.publishers.some((one) => one.uid !== undefined && one.email === email) || access.readers.some((one) => one.email === email))
}

/** Rechecks the address in the transaction. A concurrent removal or claim cannot be undone by this read. */
export function bindReader(link: LinkWithAccess, person: Person): AccessOutcome {
  const access = link.access ?? NO_ACCESS
  const readers = access.readers.map((one) => isOpenFor(one, person) ? { ...one, uid: person.uid } : one)
  const bound = { ownerUid: link.ownerUid, access: { ...access, readers } }
  if (link.access === null || !mayRead(bound, person.uid)) return { ok: false, reason: 'not-allowed' }
  return { ok: true, ...bound }
}

/** Whether this account may publish a new version: the owner, or a publisher who has accepted while the link is live. Only its owner can bring back an expired link. */
export const mayPublish = (link: LinkWithAccess & Pick<ShareRecord, 'expiresAt'>, uid: string, now: Date): boolean =>
  mayRead(link, uid) && (uid === link.ownerUid || (link.expiresAt > now && (link.access?.publishers ?? []).some((one) => one.uid === uid)))

/** Returns what a person may know about the access of a link: their own part, and everything for the owner. */
export function accessFor(link: LinkWithAccess, person: Person, now: number): LinkAccess {
  const access = currentAccess(link, now)
  const part = partOf(link, access, person)
  const invitation = part === 'invited' ? access.publishers.find((one) => isOpenFor(one, person)) : undefined
  const isOffered = part !== 'owner' && access.offer !== undefined && isOpenFor(access.offer, person)
  return {
    part,
    revision: revisionOf(access),
    ...(invitation ? { invitedBy: invitation.by } : {}),
    ...(isOffered ? { offeredBy: access.offer!.by } : {}),
    ...(part === 'owner'
      ? {
          owned: {
            ...(link.personalTeam ? { personalTeam: true } : {}),
          audience: access.audience,
            readers: access.readers.map((one) => ({ email: one.email, bound: one.uid !== undefined, ...(one.role ? { role: one.role } : {}), ...(one.external ? { external: true as const } : {}) })),
            publishers: access.publishers.map((one) => ({ email: one.email, accepted: one.uid !== undefined })),
            ...(access.offer ? { offeredTo: access.offer.email } : {}),
            changes: access.changes.toReversed(),
          },
        }
      : { audience: access.audience }),
  }
}

/** Returns the owner and access of a link after a change asked by a person, or why it is refused. */
export function changeAccess(link: LinkWithAccess, person: Person, asked: AccessRequest, now: number): AccessOutcome {
  const access = currentAccess(link, now)
  const part = partOf(link, access, person)
  const self = emailOf(person.email)
  const at = new Date(now).toISOString()
  const refused = (reason: Extract<AccessOutcome, { ok: false }>['reason']): AccessOutcome => ({ ok: false, reason })
  const changed = (kind: AccessChangeKind, next: Partial<AccessState>, who?: string, ownerUid = link.ownerUid, roles: Pick<AccessChange, 'role' | 'fromRole'> = {}): AccessOutcome => {
    const change: AccessChange = { at, by: self, kind, ...roles, ...(who === undefined ? {} : { who }) }
    const { offer, ...rest } = { ...access, ...next }
    return { ok: true, ownerUid, access: { ...rest, ...(offer ? { offer } : {}), changes: changesWith(rest.changes, change), revision: crypto.randomUUID() } }
  }
  if (!mayRead(link, person.uid)) return refused('not-allowed')
  if (asked.action === 'settle') {
    // A plain reader has no change to settle, and must not hold up the owner's.
    if (part === 'reader' && !(access.offer && isOpenFor(access.offer, person))) return refused('not-allowed')
    return { ok: true, ownerUid: link.ownerUid, access: { ...access, revision: crypto.randomUUID() } }
  }
  if (asked.action === 'set-audience') {
    if (part !== 'owner') return refused('not-allowed')
    if ((link.personalTeam || access.readers.some(one => one.external)) && asked.audience !== 'named') return refused('not-allowed')
    if (asked.audience === access.audience) return { ok: true, ownerUid: link.ownerUid, access }
    return changed(asked.audience === 'named' ? 'restricted' : 'opened', { audience: asked.audience })
  }
  if (asked.action === 'grant-role' || asked.action === 'set-role') {
    if (part !== 'owner') return refused('not-allowed')
    const email = emailOf(asked.email)
    if (!validReader(email, self, link)) return refused('bad-request')
    const matches = access.readers.filter(one => one.email === email)
    if (asked.action === 'grant-role') {
      if (matches.length) return refused('changed')
      if (access.readers.length >= READER_LIMIT) return refused('readers-full')
      const reader = { email, by: self, since: at, role: asked.role }
      return changed('named-reader', { readers: [...access.readers, reader] }, email, link.ownerUid, { role: asked.role })
    }
    const reader = matches[0]
    if (!reader || matches.length !== 1 || reader.external) return refused('changed')
    const fromRole = reader.role ?? 'commenter'
    if (fromRole === asked.role) return { ok: true, ownerUid: link.ownerUid, access }
    const readers = access.readers.map(one => one === reader ? { ...one, role: asked.role } : one)
    return changed('named-reader', { readers }, email, link.ownerUid, { fromRole, role: asked.role })
  }
  if (asked.action === 'add-readers' || asked.action === 'add-viewers') {
    if (part !== 'owner') return refused('not-allowed')
    if (!asked.emails.length || asked.emails.length > READER_LIMIT) return refused('bad-request')
    const emails = [...new Set(asked.emails.map(emailOf))]
    if (emails.some(email => !validReader(email, self, link))) return refused('bad-request')
    const known = new Set(access.readers.map(reader => reader.email))
    const added = emails.filter(email => !known.has(email))
    if (access.readers.length + added.length > READER_LIMIT) return refused('readers-full')
    if (!added.length) return { ok: true, ownerUid: link.ownerUid, access }
    const grant = asked.action === 'add-viewers' ? { role: 'viewer' as const } : {}
    const readers = [...access.readers, ...added.map(email => ({ email, by: self, since: at, ...grant }))]
    const changes = added.reduce((log, who) => changesWith(log, { at, by: self, kind: 'named-reader', who, ...grant }), access.changes)
    return { ok: true, ownerUid: link.ownerUid, access: { ...access, readers, changes, revision: crypto.randomUUID() } }
  }
  if (asked.action === 'add-reader' || asked.action === 'remove-reader') {
    if (part !== 'owner') return refused('not-allowed')
    const email = emailOf(asked.email)
    const known = access.readers.some((one) => one.email === email)
    if (asked.action === 'remove-reader') {
      return known ? changed('removed-reader', { readers: access.readers.filter((one) => one.email !== email) }, email) : refused('nothing-open')
    }
    if (!validReader(email, self, link)) return refused('bad-request')
    if (known) return { ok: true, ownerUid: link.ownerUid, access }
    if (access.readers.length >= READER_LIMIT) return refused('readers-full')
    return changed('named-reader', { readers: [...access.readers, { email, by: self, since: at }] }, email)
  }

  const without = (email: string) => access.publishers.filter((one) => one.email !== email)

  if (asked.action === 'invite' || asked.action === 'remove' || asked.action === 'offer' || asked.action === 'withdraw') {
    if (part !== 'owner') return refused('not-allowed')
    if (asked.action === 'withdraw') return access.offer ? changed('withdrawn', { offer: undefined }, access.offer.email) : refused('nothing-open')
    const email = emailOf(asked.email)
    if (!EMAIL.test(email) || (email === self && asked.action !== 'remove')) return refused('bad-request')
    const known = access.publishers.find((one) => one.email === email)
    if (asked.action === 'remove') return known ? changed('removed', { publishers: without(email) }, email) : refused('nothing-open')
    if (access.readers.some(one => one.external && one.email === email)) return refused('not-allowed')
    // Only a page from before named readers asks this. It did not say that the person would have to be named first.
    if (needsReader(access, email)) return refused('changed')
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
  // The offer records the earlier owner's verified address. Keep their account even if the address changes.
  const earlierOwner = { email: access.offer.by, uid: link.ownerUid }
  const readers = access.readers.filter((one) => isSomeoneElse(one, person) && isSomeoneElse(one, earlierOwner))
  if (readers.length >= READER_LIMIT) return refused('readers-full')
  readers.push({ ...earlierOwner, by: self, since: at, role: 'viewer' })
  const changes = changesWith(access.changes, { kind: 'named-reader', at, by: self, who: earlierOwner.email, role: 'viewer' })
  return changed('took-over', { changes, offer: undefined, readers, publishers: access.publishers.filter((one) => isSomeoneElse(one, person)) }, undefined, person.uid)
}

/** Whether an invitation or offer to this address would be for someone who cannot open the link. */
function needsReader(access: AccessState, address: string): boolean {
  const email = emailOf(address)
  return access.audience === 'named' && !access.readers.some((one) => one.email === email) &&
    !access.publishers.some((one) => one.uid !== undefined && one.email === email)
}

/**
 * Returns the owner and access of a link after a change asked for on the access the person was shown, or why it is
 * refused: `'changed'` when the access is another one by now. An invitation or offer also makes its person a reader where
 * they could not open the link, or changes nothing.
 */
export function changeShownAccess(link: LinkWithAccess, person: Person, { change, revision }: AccessRequestOn, now: number): AccessOutcome {
  const access = currentAccess(link, now)
  if (!mayRead(link, person.uid)) return { ok: false, reason: 'not-allowed' }
  if (change.action !== 'settle' && revision !== revisionOf(access)) return { ok: false, reason: 'changed' }
  if ((change.action !== 'invite' && change.action !== 'offer') || !needsReader(access, change.email)) return changeAccess(link, person, change, now)
  const named = changeAccess(link, person, { action: 'grant-role', role: 'viewer', email: change.email }, now)
  return named.ok ? changeAccess({ ...link, access: named.access }, person, change, now) : named
}

/**
 * Returns the access of a link after an operator moved it from the owner they were shown to someone whose identity a
 * Workspace administrator confirmed. It leaves no open offer. Refused when the link has another owner by now.
 */
export function moveByOperator(link: LinkWithAccess, shownOwnerUid: string, person: Person, now: number): AccessOutcome {
  if (link.personalTeam || !link.teamDomain?.trim() || link.access === null || link.ownerUid !== shownOwnerUid) return { ok: false, reason: 'not-allowed' }
  if (person.uid === link.ownerUid) return { ok: false, reason: 'nothing-open' }
  const email = emailOf(person.email)
  const { audience, readers, publishers, changes } = currentAccess(link, now)
  const change: AccessChange = { at: new Date(now).toISOString(), by: 'operator', kind: 'took-over', who: email }
  return {
    ok: true,
    ownerUid: person.uid,
    access: {
      audience,
      readers: readers.filter((one) => isSomeoneElse(one, person)),
      publishers: publishers.filter((one) => isSomeoneElse(one, person)),
      changes: changesWith(changes, change),
      revision: crypto.randomUUID(),
    },
  }
}

/** Explicit consent on the review form covers only the reviewers of this request. */
export function grantReviewReaders(link: ShareRecord, person: Person, emails: string[], revision: string, now: Date): AccessState | null {
  const access = currentAccess(link, now.getTime())
  if (person.uid !== link.ownerUid || access.audience !== 'named' || revisionOf(access) !== revision) return null
  const added = [...new Set(emails.map(emailOf))].filter(email => !mayReadAddress(link, email))
  if (!added.length || added.some(email => !isAddress(email)) || access.readers.length + added.length > READER_LIMIT) return null
  const by = emailOf(person.email)
  const at = now.toISOString()
  const readers = added.map(email => ({
    email, by, since: at, role: 'viewer' as const,
    ...(!link.personalTeam && email.split('@')[1] !== link.teamDomain ? { external: true as const } : {}),
  }))
  const changes = added.reduce((log, who) => changesWith(log, { at, by, kind: 'named-reader', role: 'viewer', who }), access.changes)
  return { ...access, readers: [...access.readers, ...readers], changes, revision: crypto.randomUUID() }
}
