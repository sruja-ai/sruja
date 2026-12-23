import type { AccessRequest, LinkAccess } from '../io/linkAccess.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import type { Reply } from '../io/shareRequest.ts'
import { changeLinkAccess, fetchLinkAccess } from '../io/teamAccess.ts'
import { withToken } from '../io/withToken.ts'

type Invitation = Extract<AccessRequest, { action: 'invite' | 'offer' }>
type Refused = Extract<Reply<unknown>, { ok: false }>

/** What one request came to: what the service says of the link now, and what to tell the person. */
export type AccessAnswer = {
  /** Undefined where the answer says nothing new. Null where access is unknown or no longer this person's to see. */
  access?: LinkAccess | null
  isDone: boolean
  /** This account may no longer open the link. */
  denied?: boolean
  /** The link has stopped. */
  isGone?: boolean
  trouble: string | null
  retryable: boolean
  /** The invitation or offer still to send, after its reader was added. */
  remaining?: Invitation
}

const CHANGE_UNKNOWN = 'We couldn’t confirm that change, so we can’t show who has access. Try again.'
const CHANGE_NOT_MADE = 'We couldn’t confirm that change. This is who has access now.'

const done = (access: LinkAccess | null): AccessAnswer => ({ access, isDone: true, trouble: null, retryable: false })
const DENIED: AccessAnswer = { access: null, isDone: false, denied: true, trouble: shareRefusalReason('restricted', 'open'), retryable: true }

function accessTrouble(refused: Refused, asked?: AccessRequest): Pick<AccessAnswer, 'trouble' | 'retryable'> {
  const { reason, status } = refused
  if (reason === 'readers-full') return { trouble: shareRefusalReason(reason, 'open'), retryable: false }
  if (status === 409 && asked?.action === 'remove-reader') return { trouble: 'That reader is no longer on the list.', retryable: true }
  if (status === 400 && asked?.action === 'add-reader') return { trouble: 'Use a teammate’s email in your Workspace, different from your own.', retryable: false }
  if (status === 404 && !asked) return { trouble: null, retryable: false }
  if (status === 404) return { trouble: 'This link has stopped working.', retryable: true }
  if (status === 409) return { trouble: 'That invitation or offer is no longer open.', retryable: true }
  if (status === 401) return { trouble: 'Sign in again to check access.', retryable: true }
  if (status === 403) return { trouble: 'You can’t make that change to this link.', retryable: true }
  if (reason === 'often') return { trouble: 'Too many changes just now. Wait a moment and try again.', retryable: true }
  if (reason === 'full') return { trouble: 'A team link can have up to 20 publishers and invitations in all.', retryable: false }
  if (status === 400) {
    const hasAddress = asked && 'email' in asked
    return {
      trouble: hasAddress ? 'Check the teammate’s email address. Use an address other than your own and sign in with a verified email.' : 'Use a Workspace sign-in with a verified email to make this change.',
      retryable: false,
    }
  }
  return { trouble: 'Could not check access with the share service.', retryable: true }
}

/** What a refusal leaves known. Only a stopped link takes away what was shown. */
function refusedAnswer(refused: Refused, asked?: AccessRequest): AccessAnswer {
  if (refused.reason === 'restricted') return DENIED
  return { ...accessTrouble(refused, asked), isDone: false, ...(refused.status === 404 ? { access: null, isGone: true } : {}) }
}

const emailOf = (address: string): string => address.trim().toLowerCase()

/** Whether this person could not open the link yet, going by what the owner was told of it. */
export function needsReader(owned: LinkAccess['owned'], address: string): boolean {
  const email = emailOf(address)
  return owned?.audience === 'named' && email !== '' &&
    !owned.readers.some((reader) => reader.email === email) &&
    !owned.publishers.some((publisher) => publisher.accepted && publisher.email === email)
}

/** Whether the link stands as the change asked for, whoever made it so. */
function isAsAsked(asked: AccessRequest, { part, owned, invitedBy, offeredBy }: LinkAccess): boolean {
  switch (asked.action) {
    case 'accept-invitation': return part === 'publisher'
    case 'accept-ownership': return part === 'owner'
    case 'decline-invitation': return invitedBy === undefined
    case 'decline-ownership': return offeredBy === undefined
    case 'leave': return part !== 'publisher'
  }
  if (!owned) return false
  switch (asked.action) {
    case 'set-audience': return owned.audience === asked.audience
    case 'add-reader': return owned.readers.some((one) => one.email === emailOf(asked.email))
    case 'remove-reader': return !owned.readers.some((one) => one.email === emailOf(asked.email))
    case 'invite': return owned.publishers.some((one) => one.email === emailOf(asked.email))
    case 'remove': return !owned.publishers.some((one) => one.email === emailOf(asked.email))
    case 'offer': return owned.offeredTo === emailOf(asked.email)
    case 'withdraw': return owned.offeredTo === undefined
  }
}

/**
 * Makes one change and returns how the link stands after it. A lost answer does not say whether the change was made, and
 * a refusal can mean that this person's rights changed meanwhile, so both read the access again.
 */
async function makeChange(id: string, asked: AccessRequest, token: string): Promise<AccessAnswer> {
  const reply = await changeLinkAccess(id, asked, token)
  if (reply.ok) return done(reply.value)
  const isUnknown = reply.status === undefined || reply.status >= 500
  if (reply.reason === 'restricted' || !(isUnknown || reply.status === 403 || reply.status === 409)) return refusedAnswer(reply, asked)
  const now = await fetchLinkAccess(id, token)
  if (now.ok) {
    if (isAsAsked(asked, now.value)) return done(now.value)
    return { access: now.value, isDone: false, ...(isUnknown ? { trouble: CHANGE_NOT_MADE, retryable: true } : accessTrouble(reply, asked)) }
  }
  if (now.reason === 'restricted') return asked.action === 'leave' ? done(null) : DENIED
  if (now.status === 404) return refusedAnswer(now, asked)
  return { access: null, isDone: false, trouble: CHANGE_UNKNOWN, retryable: true }
}

/**
 * Invites a publisher or offers the ownership, adding the person as a reader first where the link is for named people.
 * It goes by the access of this moment, not by what is on the screen. Returns null when the page has moved on.
 */
async function sendInvitation(
  id: string, asked: Invitation, shown: LinkAccess | null, isRetry: boolean, token: string, isCurrent: () => boolean,
): Promise<AccessAnswer | null> {
  const now = await fetchLinkAccess(id, token)
  if (!isCurrent()) return null
  if (!now.ok) return { ...refusedAnswer(now, asked), ...(isRetry ? { remaining: asked } : {}) }
  let latest: LinkAccess | null = now.value
  let isAdded = isRetry
  if (needsReader(now.value.owned, asked.email)) {
    // Naming a reader gives a right, so it is done only where the screen said it would be.
    if (!isRetry && !needsReader(shown?.owned, asked.email)) {
      return {
        access: now.value, isDone: false, retryable: false,
        trouble: `Only named people can open this link now, and ${asked.email} isn’t one of them. Nothing was sent. Check below, then try again.`,
      }
    }
    const added = await makeChange(id, { action: 'add-reader', email: asked.email }, token)
    if (!isCurrent()) return null
    if (!added.isDone || !added.access) return added
    latest = added.access
    isAdded = true
  }
  const sent = await makeChange(id, asked, token)
  if (sent.isDone) {
    if (!needsReader(sent.access?.owned, asked.email)) return sent
    return { ...sent, isDone: false, trouble: `${asked.email} can’t open this link yet. Add them as a reader.` }
  }
  const isStillOwner = !sent.access || sent.access.part === 'owner'
  if (!isAdded || sent.denied || sent.isGone || !isStillOwner) return sent
  const kind = asked.action === 'invite' ? 'invitation' : 'ownership offer'
  const outcome = sent.trouble === CHANGE_NOT_MADE || sent.trouble === CHANGE_UNKNOWN ? 'could not be confirmed' : 'was refused'
  return {
    access: sent.access === undefined ? latest : sent.access, isDone: false, retryable: true, remaining: asked,
    trouble: `Added ${asked.email} as a reader. The ${kind} ${outcome}.`,
  }
}

/**
 * Reads the access of a link, or makes one change to it, as the person signed in now. `shown` is what the screen says of
 * the link, and `isRetry` sends an invitation again whose reader was added. Returns the token used beside the answer,
 * or null when the page has moved on.
 */
export async function askLinkAccess(
  id: string, asked: AccessRequest | undefined, shown: LinkAccess | null, isRetry: boolean, isCurrent: () => boolean,
): Promise<{ answer: AccessAnswer; token: string } | null> {
  let token = ''
  const reply = await withToken<AccessAnswer | null>(async (word) => {
    token = word
    if (!isCurrent()) return { ok: true, value: null }
    if (asked?.action === 'invite' || asked?.action === 'offer') return { ok: true, value: await sendInvitation(id, asked, shown, isRetry, word, isCurrent) }
    if (asked) return { ok: true, value: await makeChange(id, asked, word) }
    const read = await fetchLinkAccess(id, word)
    return { ok: true, value: read.ok ? done(read.value) : refusedAnswer(read) }
  }) ?? { ok: false, reason: 'word', status: 401 } as const
  if (!isCurrent()) return null
  const answer = reply.ok ? reply.value : refusedAnswer(reply, asked)
  return answer && { answer, token }
}
