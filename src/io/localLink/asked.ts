/*
 * Startup-safe: this is the only part of the local link the first load carries. It says whether
 * the page was served by the link's command, and nothing more; the code that pairs, opens and
 * saves is loaded only when this says so (src/state/localLinkMode.ts).
 */

/** The meta tag the link's server puts in the page it serves. */
const MARK = 'meta[name="sruja-local-link"]'
const CODE = /^[A-Za-z0-9_-]{32,128}$/

/** The one-time code the page's address carries after its `#`, as `link=<code>`, or null where it names none that is whole. */
export function localLinkCodeIn(hash: string): string | null {
  const code = new URLSearchParams(hash.replace(/^#/, '')).get('link')
  return code !== null && CODE.test(code) ? code : null
}

/** What a page the link served carries for the page code: the code in its address, or null on a reload of it, which has none left. */
export type LocalLinkAsked = { code: string | null }

/**
 * Whether the page was served by the local link, read from its mark and its address. Returns
 * null for every other page, including the hosted site with a `#link=` in its address.
 */
export function localLinkIn(address: { hash: string }, root: Pick<Document, 'querySelector'>): LocalLinkAsked | null {
  if (root.querySelector(MARK) === null) return null
  const code = localLinkCodeIn(address.hash)
  if (code !== null) return { code }
  // No code and nothing else in the address: a reload, which the command must hear of. An address that came for something else is left to it.
  return address.hash === '' || address.hash === '#' ? { code: null } : null
}
