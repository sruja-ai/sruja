import type { Audience, LinkAccess } from '../io/linkAccess.ts'
import { isLinkMadeAt, sharedLinkIn } from '../io/shareAddress.ts'
import type { Followed } from './followForAccount.ts'
import { whoCanOpen } from './share.ts'

export type HandoffAccess =
  | { kind: 'checking'; message: string }
  | { kind: 'ready'; audience: Audience; audienceNote: string }
  | { kind: 'denied'; message: string }
  | { kind: 'expired'; message: string }
  | { kind: 'auth'; message: string }
  | { kind: 'unavailable'; message: string }

export type TeamsOpenResult = 'opened' | 'blocked' | 'invalid'

type PopupHandle = { opener: unknown } | null
type WindowOpener = (url: string, target: string, features: string) => PopupHandle

/** Returns the minimal message text for Slack or other chat, with only the version number and exact version link. */
export function reviewHandoffMessage(version: number, url: string): string {
  return `Please review version ${version} in Sruja: ${url}`
}

/** Returns the minimal message text sent to Microsoft Teams alongside `href`. */
export function teamsShareMessage(version: number): string {
  return `Please review version ${version} in Sruja.`
}

/**
 * Returns a Microsoft Teams share URL for a verified exact-version team link pinned to `linkMadeAt`, with link
 * previews disabled, or null if the URL is not a clean `#s=<id>&v=<version>&m=<linkMadeAt>` link.
 */
export function teamsShareUrl(url: string, version: number, linkMadeAt: string): string | null {
  if (!Number.isSafeInteger(version) || version < 1 || !isLinkMadeAt(linkMadeAt)) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (parsed.search !== '') return null
  const link = sharedLinkIn(parsed.hash)
  if (!link || link.key !== null || link.version !== version || link.linkMadeAt !== linkMadeAt) return null
  const params = new URLSearchParams({
    href: `${parsed.origin}${parsed.pathname}#s=${link.id}&v=${version}&m=${encodeURIComponent(linkMadeAt)}`,
    msgText: teamsShareMessage(version),
    preview: 'false',
  })
  return `https://teams.microsoft.com/share?${params.toString()}`
}

/** Opens the Microsoft Teams share dialog synchronously inside a user click, severing `window.opener` when allowed. */
export function openTeamsShare(
  url: string,
  version: number,
  linkMadeAt: string,
  opener: WindowOpener = (targetUrl, target, features) => window.open(targetUrl, target, features),
): TeamsOpenResult {
  const shareUrl = teamsShareUrl(url, version, linkMadeAt)
  if (shareUrl === null) return 'invalid'
  let popup: PopupHandle
  try {
    popup = opener(shareUrl, '_blank', 'popup,width=700,height=600')
  } catch {
    return 'blocked'
  }
  if (!popup) return 'blocked'
  try {
    popup.opener = null
  } catch {
    // Some embedded contexts or test mocks expose a non-writable opener property.
  }
  return 'opened'
}

/** Maps the current access check result for a link into the handoff UI state for an authorized sender. */
export function handoffAccessState(followed: Followed<LinkAccess>): HandoffAccess {
  if (followed.status === 'loading') {
    return { kind: 'checking', message: 'Checking who can open this link…' }
  }
  if (followed.status === 'signed-out') {
    return { kind: 'auth', message: 'Sign in again to check who can open this link before sharing it.' }
  }
  if (followed.status === 'refused') {
    if (followed.refusal === 'restricted' || followed.refusal === 'team') {
      return { kind: 'denied', message: 'You can no longer open this link, so sharing is turned off.' }
    }
    if (followed.refusal === 'none') {
      return { kind: 'expired', message: 'This link has expired or been stopped, so sharing is turned off.' }
    }
    if (followed.refusal === 'word') {
      return { kind: 'auth', message: 'Your sign-in is too old to check who can open this link. Sign in again to share it.' }
    }
    return { kind: 'unavailable', message: 'Could not check who can open this link. Try again before sharing.' }
  }
  if (followed.status !== 'ready' || !followed.heard) {
    return { kind: 'unavailable', message: 'Could not check who can open this link. Try again before sharing.' }
  }
  if (followed.heard.part !== 'owner' && followed.heard.part !== 'publisher') {
    return { kind: 'denied', message: 'Only the owner and accepted publishers can share this review.' }
  }
  const audience = followed.heard.owned?.audience ?? followed.heard.audience
  if (audience === undefined) {
    return { kind: 'unavailable', message: 'We couldn’t confirm who can open this link. Try again before sharing.' }
  }
  return { kind: 'ready', audience, audienceNote: whoCanOpen(audience) }
}
