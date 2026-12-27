import { onThisMachine, PERSONAL_LINK_LIMIT, READER_LIMIT } from './shareProtocol.ts'

/*
 * One request to the share service: its address, the time to wait, and the reasons it gives for a refusal. What is asked
 * is in `share.ts` and `workspaceDirectory.ts`.
 */

/** A service's address as it is asked: with nothing after its last slash, which each path brings itself. */
const tidy = (at: string): string => at.trim().replace(/\/+$/, '')

/** The share service this build talks to, or nothing where none is set up. */
const BUILT_SERVICE = tidy((import.meta.env.VITE_SHARE_SERVICE as string | undefined) ?? '')

let service: string = BUILT_SERVICE

/** Names the share service the app talks to. A test sets its own; with null, the one this build was given. */
export function shareServiceIs(at: string | null): void {
  service = tidy(at ?? BUILT_SERVICE)
}

/**
 * Whether links can be made and opened here: a service is configured at an address the edit word can
 * be sent to, and this page can encrypt. Over plain HTTP the edit word would be readable in transit,
 * so plain HTTP is allowed only when the service runs on this machine.
 */
export function sharingOn(at: string = service): boolean {
  if (at === '' || typeof globalThis.crypto?.subtle === 'undefined') return false
  try {
    const { protocol } = new URL(at)
    return protocol === 'https:' || (protocol === 'http:' && onThisMachine(at))
  } catch {
    return false
  }
}

/** The address of the share service, without a slash at the end. Empty when none is set up. */
export const shareServiceAddress = (): string => service

/** How the service says it kept or gave nothing. With `no-answer` nothing did; with `bad-answer` something did that will not read. */
export type Refusal = 'name' | 'word' | 'origin' | 'proof' | 'setup' | 'size' | 'often' | 'none' | 'empty' | 'shape' | 'team' | 'restricted' | 'private-channel' | 'links-full' | 'readers-full' | 'threads-full' | 'replies-full' | 'feedback-message' | 'reviewers' | 'review-exists' | 'reviews-full' | 'version' | 'audience' | 'changed' | 'address' | 'hook' | 'hooks' | 'full' | 'unknown' | 'no-answer' | 'bad-answer' | 'slack-none' | 'slack-revoked' | 'slack-scope' | 'slack-unmapped' | 'slack-guest' | 'slack-team' | 'slack-limited' | 'slack-refused' | 'slack-withdrawn' | 'slack-owner' | 'reviewer-gone' | 'reviewer-decided' | 'reviewer-shut-out' | 'teams-unmapped' | 'teams-binding-unverified' | 'teams-binding-revoked' | 'teams-tenant-mismatch' | 'teams-account-mismatch' | 'teams-guest' | 'teams-bot' | 'teams-disabled' | 'teams-email-mismatch' | 'teams-lookup-unavailable' | 'teams-limited' | 'teams-refused' | 'teams-not-installed' | 'installation-inactive' | 'installation-revoked' | 'installation-disconnected' | 'installation-stale' | 'ownership-changed' | 'assignment-stale' | 'reviewer-access-lost' | 'authorization-revoked' | 'untrusted-service-url' | 'installer-binding-missing' | 'installer-binding-unverified' | 'installer-owner-mismatch' | 'pre-send-guard-unavailable' | 'pre-send-guard-error'

const REFUSALS: readonly Refusal[] = ['name', 'word', 'origin', 'proof', 'setup', 'size', 'often', 'none', 'empty', 'shape', 'team', 'restricted', 'private-channel', 'links-full', 'readers-full', 'threads-full', 'replies-full', 'feedback-message', 'reviewers', 'review-exists', 'reviews-full', 'version', 'audience', 'changed', 'address', 'hook', 'hooks', 'full', 'unknown', 'slack-none', 'slack-revoked', 'slack-scope', 'slack-unmapped', 'slack-guest', 'slack-team', 'slack-limited', 'slack-refused', 'slack-withdrawn', 'slack-owner', 'reviewer-gone', 'reviewer-decided', 'reviewer-shut-out', 'teams-unmapped', 'teams-binding-unverified', 'teams-binding-revoked', 'teams-tenant-mismatch', 'teams-account-mismatch', 'teams-guest', 'teams-bot', 'teams-disabled', 'teams-email-mismatch', 'teams-lookup-unavailable', 'teams-limited', 'teams-refused', 'teams-not-installed', 'installation-inactive', 'installation-revoked', 'installation-disconnected', 'installation-stale', 'ownership-changed', 'assignment-stale', 'reviewer-access-lost', 'authorization-revoked', 'untrusted-service-url', 'installer-binding-missing', 'installer-binding-unverified', 'installer-owner-mismatch', 'pre-send-guard-unavailable', 'pre-send-guard-error']

/** `status` is the HTTP status of a refusal, given where the caller tells refusals apart by it. */
export type Reply<T> = { ok: true; value: T } | { ok: false; reason: Refusal; status?: number }

/**
 * The message for a refused service call, or one that could not be made, by what was being attempted (make, open, stop,
 * publish). States what happened and what to do next, in words for the person who sees it.
 */
export function shareRefusalReason(reason: Refusal, about: 'link' | 'open' | 'stop' | 'publish'): string {
  if (reason === 'restricted') return 'Ask the owner to add you as a reader of this team link.'
  if (reason === 'private-channel') return 'Chat channels are paused while this link is for named readers.'
  if (reason === 'links-full') return `A personal account can have up to ${PERSONAL_LINK_LIMIT} team links. Stop one you no longer need under My links, then try again.`
  if (reason === 'readers-full') return `This link can have up to ${READER_LIMIT} named readers. Remove readers or add fewer addresses.`
  if (reason === 'threads-full') return 'This link has 100 open threads. Resolve one to start another.'
  if (reason === 'replies-full') return 'This thread has 20 replies. Start a new thread.'
  if (reason === 'feedback-message') return 'Write a message of 1 to 1,000 characters.'
  if (reason === 'team') return 'This team link is for one Workspace. Sign in with that account to open it.'
  // A beaten publish and channel trouble say their one thing wherever they are met.
  if (reason === 'version') return 'Someone published a newer version just now. Reload the latest, then publish again.'
  if (reason === 'audience') return 'Who can open this link has just changed, so nothing was published. Check who it is for now, then publish again.'
  if (reason === 'hook') return 'The channel did not take the message. Check the webhook URL, or make a new one.'
  if (reason === 'hooks') return 'A link can have at most three channels.'
  if (reason === 'full') return 'The directory of your Workspace lists as many links as it can. Remove one that is no longer needed, then try again.'
  if (reason === 'word' && about === 'open') return 'Your sign-in is too old for this team link. Sign in again to open it.'
  switch (reason) {
    case 'none':
      return about === 'open' ? 'This link opens nothing. The share may have run out, or been stopped.' : 'There was no share left to take away.'
    case 'no-answer':
      return about === 'open' ? 'The share service did not answer. Try the link again in a moment.' : `The share service did not answer. ${about === 'link' ? 'Nothing was sent' : 'The link may still work'}.`
    case 'proof':
      return 'The check that a person asked did not hold. Try once more.'
    case 'often':
      return 'Many links have been made from this address in a minute. Wait a moment, then try again.'
    case 'size':
      return 'This diagram is larger than a link can hold. Download it and send the file instead.'
    case 'shape':
      return 'What was sent was not a sealed diagram. Nothing was kept.'
    case 'word':
      return about === 'stop' ? 'The share service would not take this one away.' : 'This link can no longer be changed from here. Stop it and make a new one.'
    case 'setup':
      return 'The share service is not set up completely. Whoever runs it needs to look at it.'
    case 'origin':
      return 'This page is not one the share service takes from.'
    default:
      return `The share service answered in a way this app cannot read. ${about === 'link' ? 'Nothing was kept' : 'Try again in a moment'}.`
  }
}

let fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init)

/** Sets the fetch line the app asks the share service through; tests stand one in. */
export function shareFetchIs(replacement: typeof fetch): void {
  fetcher = replacement
}

// How long to wait for each kind of answer before giving up, in milliseconds. A put carries the most and waits longest.
export const WAIT_ASK = 10_000
export const WAIT_READ = 20_000
export const WAIT_SEND = 60_000

/** Sends a request to the share service. Returns `no-answer` when no service is set up, or it does not answer in time. */
export async function askShareServiceFor(path: string, init: RequestInit, wait: number): Promise<Response | Refusal> {
  if (service === '') return 'no-answer'
  // AbortSignal.timeout landed in Safari 17.4; an AbortController with a timer works in every Safari version.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), wait)
  try {
    return await fetcher(`${service}${path}`, { ...init, signal: controller.signal })
  } catch {
    return 'no-answer'
  } finally {
    clearTimeout(timer)
  }
}

/** One of the refusal reasons the service is known to give. */
export async function readRefusal(response: Response): Promise<Refusal> {
  const said = (await response.json().catch(() => null)) as { error?: unknown } | null
  return REFUSALS.find((reason) => said?.error === reason) ?? 'bad-answer'
}
