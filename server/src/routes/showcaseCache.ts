import { SHOWCASE_SVG_VERSION, showcasePayloadDigest, type ShowcasePageRecord } from '../showcaseStore.ts'

/*
 * Bounded HTML LRU cache, read concurrency bound, and environment parsers for
 * public showcase pages. Kept free of Node-only imports so `service.ts`
 * type-checks in the browser build.
 */

export const DEFAULT_SHOWCASE_MAX_CONCURRENT_READS = 32
export const SHOWCASE_PAGE_CACHE_MAX_ENTRIES = 64
export const SHOWCASE_PAGE_CACHE_MAX_BYTES = 8 * 1024 * 1024

export type ShowcaseReadBound = {
  acquire(): boolean
  release(): void
  readonly active: number
  readonly max: number
}

export type ShowcasePageCache = {
  get(key: string): string | undefined
  set(key: string, html: string): void
  deleteByPageId(id: string): void
  readonly size: number
  readonly bytes: number
}

export type ShowcaseCacheCodec = {
  compress(html: string): Uint8Array
  decompress(bytes: Uint8Array): string
}

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

export function showcaseCacheKey(page: ShowcasePageRecord, payloadText: string | null, inlineSvg?: string | null): string {
  return JSON.stringify([
    page.id,
    page.updatedAt,
    page.title,
    page.authorName,
    page.licence,
    page.stockCard === true,
    SHOWCASE_SVG_VERSION,
    showcasePayloadDigest(payloadText),
    showcasePayloadDigest(inlineSvg ?? null),
  ])
}

/** Bounded LRU cache storing UTF-8 (or compressed) bytes so rotating large pages do not thrash cache memory. */
export function createShowcasePageCache(
  maxEntries: number = SHOWCASE_PAGE_CACHE_MAX_ENTRIES,
  maxBytes: number = SHOWCASE_PAGE_CACHE_MAX_BYTES,
  codec?: ShowcaseCacheCodec,
): ShowcasePageCache {
  const entries = new Map<string, { payload: Uint8Array; bytes: number; pageId: string }>()
  let totalBytes = 0
  return {
    get(key) {
      const hit = entries.get(key)
      if (!hit) return undefined
      entries.delete(key)
      entries.set(key, hit)
      return codec ? codec.decompress(hit.payload) : utf8Decoder.decode(hit.payload)
    },
    set(key, html) {
      const payload = codec ? codec.compress(html) : utf8Encoder.encode(html)
      const bytes = payload.byteLength
      if (bytes > maxBytes || maxEntries <= 0) return
      const existing = entries.get(key)
      if (existing) {
        totalBytes -= existing.bytes
        entries.delete(key)
      }
      while (entries.size >= maxEntries || totalBytes + bytes > maxBytes) {
        const oldest = entries.keys().next().value
        if (oldest === undefined) break
        const removed = entries.get(oldest)
        if (removed) totalBytes -= removed.bytes
        entries.delete(oldest)
      }
      let pageId = ''
      try {
        const parsed = JSON.parse(key) as unknown
        if (Array.isArray(parsed) && typeof parsed[0] === 'string') pageId = parsed[0]
      } catch {
        // Key always originates from showcaseCacheKey; leave pageId empty otherwise.
      }
      entries.set(key, { payload, bytes, pageId })
      totalBytes += bytes
    },
    deleteByPageId(id) {
      for (const [key, entry] of entries) {
        if (entry.pageId === id) {
          totalBytes -= entry.bytes
          entries.delete(key)
        }
      }
    },
    get size() {
      return entries.size
    },
    get bytes() {
      return totalBytes
    },
  }
}

/** Parses a comma-separated list of moderator Firebase UIDs. */
export function parseShowcaseModerators(raw: string | undefined): Set<string> {
  const result = new Set<string>()
  if (!raw) return result
  for (const part of raw.split(',')) {
    const uid = part.trim()
    if (uid !== '') result.add(uid)
  }
  return result
}

/** Parses the per-instance concurrent public read limit, falling back to the default for invalid values. */
export function parseShowcaseReadLimit(raw: string | undefined): number {
  if (!raw) return DEFAULT_SHOWCASE_MAX_CONCURRENT_READS
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_SHOWCASE_MAX_CONCURRENT_READS
}

/** Per-instance concurrency bound for public showcase reads so bursts never starve private sharing. */
export function createShowcaseReadBound(max: number = DEFAULT_SHOWCASE_MAX_CONCURRENT_READS): ShowcaseReadBound {
  const limit = Number.isInteger(max) && max > 0 ? max : DEFAULT_SHOWCASE_MAX_CONCURRENT_READS
  let active = 0
  return {
    acquire() {
      if (active >= limit) return false
      active += 1
      return true
    },
    release() {
      if (active > 0) active -= 1
    },
    get active() {
      return active
    },
    get max() {
      return limit
    },
  }
}
