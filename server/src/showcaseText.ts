import { PUBLIC_LIMITS, UNSAFE_PUBLIC_TEXT, publicText } from '../../src/io/publicDiagramFormat.ts'

/*
 * Shared text cleaning for showcase metadata (author names, stored titles,
 * report fields) using the same `#1492` rules that reject lone surrogates,
 * control characters, bidi overrides, invisible fillers, and tag characters.
 * Kept free of Node-only imports so `routes/showcaseWrite.ts` type-checks in
 * the browser build alongside `service.ts`.
 */

const UNSAFE_GLOBAL = new RegExp(UNSAFE_PUBLIC_TEXT.source, 'gu')
const LONE_SURROGATE_GLOBAL = /\p{Cs}/gu

/** Maximum code points kept for a publisher's display name. */
export const SHOWCASE_AUTHOR_MAX = PUBLIC_LIMITS.title

/** Removes lone surrogates and `#1492` unsafe characters, trims, and bounds length in code points. */
export function cleanShowcaseText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return ''
  const stripped = raw.replace(LONE_SURROGATE_GLOBAL, '').replace(UNSAFE_GLOBAL, '').trim()
  if (stripped === '') return ''
  return [...stripped].slice(0, max).join('')
}

/** Cleans an account's display name for public pages, cards, and copy metadata. */
export function cleanAuthorName(raw: unknown): string {
  return cleanShowcaseText(raw, SHOWCASE_AUTHOR_MAX)
}

/** Returns whether `value` is a valid non-empty showcase text field (no lone surrogates, control, or bidi chars). */
export function isSafeShowcaseText(value: unknown, max: number): value is string {
  return publicText(value, max)
}
