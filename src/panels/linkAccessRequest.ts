import { PUBLISHER_LIMIT } from '../io/shareProtocol.ts'
import type { LinkAccess, LinkAccessChange } from '../io/linkAccess.ts'
import { isGithubSignInOn } from '../io/githubSignIn.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import type { Reply } from '../io/shareRequest.ts'
import { changeLinkAccess, fetchLinkAccess, fetchRenewalAccess } from '../io/teamAccess.ts'
import { withToken } from '../io/withToken.ts'

type Refused = Extract<Reply<unknown>, { ok: false }>

/** What one request came to: what the service says of the link now, and what to tell the person. */
export type AccessAnswer = {
  /** Undefined where the answer says nothing new. Null where access is unknown or no longer this person's to see. */
  access?: LinkAccess | null
  isDone: boolean
  /** This account may no longer open the link. */
  denied?: boolean
  trouble: string | null
  retryable: boolean
}

const CHANGE_UNKNOWN = 'We couldn’t confirm that change, so we can’t show who has access.'
const NO_ANSWER = 'We didn’t get an answer to that change. This is who has access now.'
const SERVICE_UPDATING = 'The share service is being updated, so nothing was changed. Try again in a moment.'
const ACCESS_CHANGED = 'Access to this link changed in the meantime, so nothing was changed now. Check it, then try again.'

const done = (access: LinkAccess | null): AccessAnswer => ({ access, isDone: true, trouble: null, retryable: false })
const DENIED: AccessAnswer = { access: null, isDone: false, denied: true, trouble: shareRefusalReason('restricted', 'open'), retryable: true }

/**
 * Links with a change that was asked for in this page and never answered, by account. The service may still make it, so
 * nothing is said of their access until it has been settled.
 */
const unsettledLinks = new Map<string, symbol>()

function accessTrouble({ reason, status }: Refused, asked?: LinkAccessChange): Pick<AccessAnswer, 'trouble' | 'retryable'> {
  if (reason === 'changed') return { trouble: ACCESS_CHANGED, retryable: false }
  if (reason === 'readers-full') return { trouble: shareRefusalReason(reason, 'open'), retryable: false }
  if (status === 409 && asked?.action === 'remove-reader') return { trouble: 'That reader is no longer on the list.', retryable: true }
  if (status === 400 && (asked?.action === 'add-reader' || asked?.action === 'grant-role')) return { trouble: isGithubSignInOn() ? 'Use the verified address your teammate signs in with, different from your own.' : 'Use a teammate’s verified Google email, different from your own.', retryable: false }
  if (status === 400 && (asked?.action === 'add-readers' || asked?.action === 'add-viewers')) return { trouble: isGithubSignInOn() ? 'No readers were added. Check the address each teammate signs in with and exclude your own.' : 'No readers were added. Check each teammate’s Google email and exclude your own.', retryable: false }
  if (status === 404 && !asked) return { trouble: null, retryable: false }
  if (status === 404) return { trouble: 'This link has stopped working.', retryable: true }
  if (status === 409) return { trouble: 'That invitation or offer is no longer open.', retryable: true }
  if (status === 401) return { trouble: 'Sign in again to check access.', retryable: true }
  if (status === 403) return { trouble: 'You can’t make that change to this link.', retryable: true }
  if (reason === 'often') return { trouble: 'Too many changes just now. Wait a moment and try again.', retryable: true }
  if (reason === 'full') return { trouble: `A team link can have up to ${PUBLISHER_LIMIT} publishers and invitations in all.`, retryable: false }
  if (status === 400) {
    const hasAddress = asked && 'email' in asked
    return {
      trouble: hasAddress ? 'Check the teammate’s email address. Use an address other than your own and sign in with a verified email.' : 'Use a Workspace sign-in with a verified email to make this change.',
      retryable: false,
    }
  }
  return { trouble: 'Could not check access with the share service.', retryable: true }
}

/** What a refusal leaves known. A stopped link takes away what was shown. */
function refusedAnswer(refused: Refused, asked?: LinkAccessChange): AccessAnswer {
  if (refused.reason === 'restricted') return DENIED
  return { ...accessTrouble(refused, asked), isDone: false, ...(refused.status === 404 ? { access: null } : {}) }
}

const emailOf = (address: string): string => address.trim().toLowerCase()

/** Whether this person could not open the link yet, going by what the owner was told of it. The service then names them a reader with the invitation or offer. */
export function needsReader(owned: LinkAccess['owned'], address: string): boolean {
  const email = emailOf(address)
  return owned?.audience === 'named' && email !== '' &&
    !owned.readers.some((reader) => reader.email === email) &&
    !owned.publishers.some((publisher) => publisher.accepted && publisher.email === email)
}

/** Whether the link stands as the change asked for, whoever made it so. */
function isAsAsked(asked: LinkAccessChange, { part, owned, invitedBy, offeredBy }: LinkAccess): boolean {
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
    case 'grant-role':
    case 'set-role': return owned.readers.some(one => one.email === emailOf(asked.email) && (one.role ?? 'commenter') === asked.role)
    case 'add-viewers': return asked.emails.every(email => owned.readers.some(reader => reader.email === emailOf(email) && reader.role === 'viewer'))
    case 'add-readers': return asked.emails.every(email => owned.readers.some(reader => reader.email === emailOf(email)))
    case 'add-reader': return owned.readers.some((one) => one.email === emailOf(asked.email))
    case 'remove-reader': return !owned.readers.some((one) => one.email === emailOf(asked.email))
    case 'invite': return owned.publishers.some((one) => one.email === emailOf(asked.email))
    case 'remove': return !owned.publishers.some((one) => one.email === emailOf(asked.email))
    case 'offer': return owned.offeredTo === emailOf(asked.email)
    case 'withdraw': return owned.offeredTo === undefined
  }
}

/** What was typed cannot be used, or a list is full. The access shown still stands. Any other 400 is from a service that cannot read the request. */
const isAboutInput = ({ reason }: Refused): boolean => reason === 'address' || reason === 'full' || reason === 'readers-full'

const isUnanswered = (refused: Refused): boolean => refused.status === undefined || refused.status >= 500

/** Reads the access of a link. Where a change to it was never answered, that change is settled first, so it cannot be made after this read. */
async function readAccess(id: string, key: string, token: string): Promise<Reply<LinkAccess>> {
  const attempt = unsettledLinks.get(key)
  if (attempt === undefined) return fetchLinkAccess(id, token)
  const settled = await changeLinkAccess(id, { action: 'settle' }, token)
  // A newer attempt can start while this settlement's answer is on the way.
  if (unsettledLinks.get(key) !== attempt) return { ok: false, reason: 'no-answer' }
  if (settled.ok && settled.value) {
    unsettledLinks.delete(key)
    return { ok: true, value: settled.value }
  }
  if (settled.ok || isUnanswered(settled) || settled.status === 400 || settled.status === 401 || settled.reason === 'often') return settled.ok ? { ok: false, reason: 'bad-answer' } : settled
  // Refused for good: the link has stopped, or this person has no part in it left that a change could use.
  unsettledLinks.delete(key)
  return settled.status === 403 && settled.reason !== 'restricted' ? fetchLinkAccess(id, token) : settled
}

/**
 * Makes one change on the access the person was shown, and returns how the link stands after it. A lost answer does not say
 * whether the change was made, and a refusal can mean that this person's rights are others by now. Both hide what was
 * shown through `withdraw` and ask the service again.
 */
async function makeChange(id: string, key: string, asked: LinkAccessChange, shown: LinkAccess | null, token: string, withdraw: () => void, isCurrent: () => boolean): Promise<AccessAnswer | null> {
  if (shown?.revision === undefined) return { isDone: false, trouble: SERVICE_UPDATING, retryable: true }
  const attempt = Symbol()
  unsettledLinks.set(key, attempt)
  const reply = await changeLinkAccess(id, asked, token, shown.revision)
  const isUnknown = !reply.ok && isUnanswered(reply)
  const pending = unsettledLinks.get(key)
  if (!isUnknown && pending === attempt) unsettledLinks.delete(key)
  if (!isCurrent()) return null
  if (pending !== undefined && pending !== attempt) return { access: null, isDone: false, trouble: CHANGE_UNKNOWN, retryable: true }
  if (reply.ok) return done(reply.value)
  if (reply.reason === 'restricted' || reply.status === 404 || isAboutInput(reply)) return refusedAnswer(reply, asked)
  withdraw()
  const now = await readAccess(id, key, token)
  if (now.ok) {
    if (isUnknown && isAsAsked(asked, now.value)) return done(now.value)
    if (now.value.revision === undefined) return { access: now.value, isDone: false, trouble: SERVICE_UPDATING, retryable: true }
    return { access: now.value, isDone: false, ...(isUnknown ? { trouble: NO_ANSWER, retryable: false } : accessTrouble(reply, asked)) }
  }
  if (now.reason === 'restricted') return isUnknown && asked.action === 'leave' ? done(null) : DENIED
  if (now.status === 404) return refusedAnswer(now, asked)
  return { access: null, isDone: false, ...(isUnknown ? { trouble: CHANGE_UNKNOWN } : accessTrouble(reply, asked)), retryable: true }
}

/**
 * Reads the access of a link, or makes one change to it, as the person signed in now. `shown` is what the screen says of
 * the link. `withdraw` is called where that can no longer be relied on, before the service is asked again. Returns the
 * token used beside the answer, or null when the page has moved on.
 */
export async function askLinkAccess(
  id: string, uid: string, asked: LinkAccessChange | undefined, shown: LinkAccess | null, isCurrent: () => boolean, withdraw: () => void,
  allowRenewal = false,
): Promise<{ answer: AccessAnswer; token: string } | null> {
  const key = JSON.stringify([uid, id])
  let token = ''
  const reply = await withToken<AccessAnswer | null>(async (word) => {
    token = word
    if (!isCurrent()) return { ok: true, value: null }
    if (asked) return { ok: true, value: await makeChange(id, key, asked, shown, word, withdraw, isCurrent) }
    let read = await readAccess(id, key, word)
    if (allowRenewal && !read.ok && read.status === 404 && isCurrent()) read = await fetchRenewalAccess(id, word)
    if (read.ok) return { ok: true, value: done(read.value) }
    return { ok: true, value: unsettledLinks.has(key) ? { access: null, isDone: false, trouble: CHANGE_UNKNOWN, retryable: true } : refusedAnswer(read) }
  }) ?? { ok: false, reason: 'word', status: 401 } as const
  if (!isCurrent()) return null
  const answer = reply.ok ? reply.value : refusedAnswer(reply, asked)
  return answer && { answer, token }
}
