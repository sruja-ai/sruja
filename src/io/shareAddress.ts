import { lensOf, type Lens } from './navLink.ts'
import { KEY_AS_LINK, freshLinkText } from './shareCrypto.ts'
import { SHARE_ID } from './shareProtocol.ts'

export type SharedLink = { id: string; key: string }

/** A new name for a share: twelve bytes that no other share will have. */
export const newShareId = (): string => freshLinkText(12)

/** A new word for a share: thirty-two bytes, kept in this browser and sent only to the service. */
export const newShareWord = (): string => freshLinkText(32)

/**
 * Builds the link for a share: this page with the share name (and key, unless team) after the #.
 * Anything that followed the # before is replaced.
 */
export function linkTo(page: string, share: { id: string; key: string | null }): string {
  const { origin, pathname, search } = new URL(page)
  // Where this browser stands in its own diagrams, and which language it asked to be shown in once,
  // are nobody else's business along with it: they come out, and what the page carried besides stays.
  const rest = new URLSearchParams(search)
  for (const gone of ['system', 'diagram', 'lens', 'overview', 'lang']) rest.delete(gone)
  const kept = rest.toString()
  const where = `${origin}${pathname}${kept ? `?${kept}` : ''}`
  return share.key ? `${where}#s=${share.id}&k=${share.key}` : `${where}#s=${share.id}`
}

/**
 * Builds a deep link that opens the system at one diagram with one block chosen (spec 19, N.2b):
 * the share's link with `&d=<diagram>&b=<block>` appended in the #. Returns null for a diagram kept
 * only in this browser, which no one else can open.
 */
export function linkToHere(page: string, share: { id: string; key: string | null } | null, at: { diagram: string; block?: string; system?: string; lens?: Lens }): string | null {
  if (!share) return null
  const base = linkTo(page, share)
  const extra = [
    at.system ? `sys=${encodeURIComponent(at.system)}` : '',
    `d=${encodeURIComponent(at.diagram)}`,
    at.block ? `b=${encodeURIComponent(at.block)}` : '',
    at.lens ? `lens=${at.lens}` : '',
  ]
    .filter(Boolean)
    .join('&')
  return `${base}&${extra}`
}

const ISO_LINK_MADE_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/** Whether `value` is a canonical UTC ISO timestamp matching a link's `linkMadeAt` identity. */
export function isLinkMadeAt(value: string): boolean {
  if (!ISO_LINK_MADE_AT.test(value)) return false
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString() === value
}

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

/** What a page's address names after its #: sealed (`key` set) or team (`key` null, with optional exact `version` and `linkMadeAt` pair). */
export type OpenedLink = SharedLink | { id: string; key: null; version?: number; linkMadeAt?: string }

/** The share a page's address names after its #, or null where it names none, one that is not whole, or a malformed version pin. */
export function sharedLinkIn(hash: string): OpenedLink | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  const id = asked.get('s')
  const key = asked.get('k')
  const versions = asked.getAll('v')
  const madeAts = asked.getAll('m')
  if (!id || !SHARE_ID.test(id)) return null
  // A team link is `#s=<id>` with no `k`, optionally pinned to one exact link instance and version via `&v=<n>&m=<linkMadeAt>`.
  if (key === null || key === '') {
    if (versions.length === 0 && madeAts.length === 0) return { id, key: null }
    if (versions.length !== 1 || madeAts.length !== 1) return null
    if (!/^[1-9]\d*$/.test(versions[0]!) || !isLinkMadeAt(madeAts[0]!)) return null
    const version = Number(versions[0])
    return Number.isSafeInteger(version) && version >= 1 ? { id, key: null, version, linkMadeAt: madeAts[0]! } : null
  }
  // Encrypted anonymous links have no version history; refuse a mixed link instead of ignoring `v` or `m`.
  if (versions.length > 0 || madeAts.length > 0) return null
  return KEY_AS_LINK.test(key) ? { id, key } : null
}

/** The diagram and block a share link asks for after its key: `&d=` and `&b=` in the `#`. */
export function linkTargetIn(hash: string): { diagram: string; block?: string; system?: string; lens?: Lens } | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  const diagram = asked.get('d')
  if (!diagram) return null
  const block = asked.get('b')
  const system = asked.get('sys') ?? undefined
  const lens = lensOf(asked.get('lens'))
  return { diagram, ...(lens ? { lens } : {}), ...(block ? { block } : {}), ...(system ? { system } : {}) }
}

/** The system a link names, so the recipient lands in the system the diagram belongs to. Nothing when it names none. */
export function systemInLink(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('sys')
}
