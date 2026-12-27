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

/**
 * One finding of a published version, as a link to it names the finding: the diagram by the id it has in the published
 * file (null where the version is one diagram, which has none), the rule, and the block or connection it asks about.
 * Nothing here is a name or a question: whoever opens it reads those from the version.
 */
export type FindingAddress = { diagram: string | null; rule: string; target: string }

/** The most characters an id in a link may have, so a link never grows long. */
const LINK_ID_MAX = 200

/**
 * Whether `value` can stand for an id in a link: some characters, none a control character, none a surrogate without its
 * pair (which cannot be written into a link address, and would throw as it was), and not too many.
 */
export const isLinkId = (value: string): boolean =>
  value.length >= 1 && value.length <= LINK_ID_MAX && !Array.from(value).some((character) => { const code = character.codePointAt(0)!; return code < 0x20 || code === 0x7f || (code >= 0xd800 && code <= 0xdfff) })

/** One named id in a link: its one whole value, or whether it was asked for at all and could not be read. */
function idIn(asked: URLSearchParams, name: string): { id: string | null; whole: boolean } {
  const all = asked.getAll(name)
  if (all.length === 0) return { id: null, whole: true }
  return all.length === 1 && isLinkId(all[0]!) ? { id: all[0]!, whole: true } : { id: null, whole: false }
}

/**
 * The finding a page's address names after its version pin (`&r=<rule>&t=<target>`, with `&d=<diagram>` where the version
 * has more than one), or null where the link is pinned to a version and names none. `'malformed'` where a finding is named
 * on a link that is not an exact team version, or what it names is not whole: half a finding is never read as another.
 */
export function findingIn(hash: string): FindingAddress | 'malformed' | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  // An older link names a diagram and a block to land on (`linkTargetIn`): that is no finding, however whole it is.
  if (!asked.has('r') && !asked.has('t')) return null
  const rule = idIn(asked, 'r')
  const target = idIn(asked, 't')
  const diagram = idIn(asked, 'd')
  const link = sharedLinkIn(hash)
  if (!rule.whole || !target.whole || !diagram.whole || rule.id === null || target.id === null) return 'malformed'
  // Only an exact version can be asked about a finding: the latest is never opened in its place.
  if (link === null || link.key !== null || link.version === undefined) return 'malformed'
  return { diagram: diagram.id, rule: rule.id, target: target.id }
}

/** Said where a link to a finding names one that cannot be read: the version opens, as a link to the version alone would open it. */
export const FINDING_UNREADABLE = 'The link names a question that could not be read, so the version is shown without it.'
/** Said where the version opened but its question could not be shown, because the part of the app that lands on it could not be loaded. */
export const FINDING_NOT_SHOWN = 'The question the link names could not be shown. Reload the page to try it again.'
