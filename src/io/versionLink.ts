import { isLinkMadeAt } from './shareAddress.ts'
import { SHARE_ID } from './shareProtocol.ts'

/**
 * Builds a link to one exact published version of a specific team share instance: this page's origin and path with
 * `#s=<id>&v=<version>&m=<linkMadeAt>`. Drops all query parameters and any previous fragment so keys, tokens, notes or
 * local routes never travel in it. Returns null if any argument is invalid.
 */
export function versionLinkTo(page: string, share: string, version: number, linkMadeAt: string): string | null {
  if (!SHARE_ID.test(share) || !Number.isSafeInteger(version) || version < 1 || !isLinkMadeAt(linkMadeAt)) return null
  let parsed: URL
  try {
    parsed = new URL(page)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  return `${parsed.origin}${parsed.pathname}#s=${share}&v=${version}&m=${encodeURIComponent(linkMadeAt)}`
}
