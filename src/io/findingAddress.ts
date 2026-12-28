import { sharedLinkIn } from './shareAddress.ts'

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
