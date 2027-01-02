/*
 * Compares a Firebase Hosting preview URL for sruja-home against live sruja.ai
 * and checks that /d/<id> and /d/<id>/card.png reach sruja-share with SHOWCASE off.
 * Zero external dependencies; runs under Node or Bun.
 */
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_LIVE_ORIGIN = 'https://sruja.ai'
export const REQUEST_TIMEOUT_MS = 15_000

// /features has a real directory index in dist-home/features/index.html and site/features/index.html,
// so requesting /features without a trailing slash verifies Firebase Hosting's 301 redirect behavior.
export const PARITY_PATHS = Object.freeze([
  '/',
  '/features/',
  '/features',
  '/docs/',
  '/whats-new/',
  '/terms.html',
  '/privacy.html',
  '/404.html',
  '/robots.txt',
  '/sitemap.xml',
  '/home.css',
  '/home.js',
  '/fonts/space-grotesk-latin.woff2',
  '/images/sruja-logo.svg',
  '/nonexistent-xyz-1491/',
])

const securityHeaders = ['content-security-policy', 'x-content-type-options', 'referrer-policy']

export const SHOWCASE_PROBE_ID = 'abcdefghijklmnop'
export const SHOWCASE_DISABLED_PAGE_TEXT = 'This public page is not available. Ask the sender for a current link.'
export const MARKETING_404_MARKERS = Object.freeze([
  'Nothing at this address',
  'There is nothing at this address.',
])

function normalizeBaseUrl(raw, label) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`Invalid ${label} URL: ${raw}`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${label} URL must use http or https: ${raw}`)
  }
  return url.origin
}

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function normalizedContentType(headers) {
  return (headers.get('content-type') ?? '').trim().toLowerCase()
}

function redirectTargetPath(locationHeader, baseOrigin) {
  if (!locationHeader) return ''
  try {
    const target = new URL(locationHeader, baseOrigin)
    return `${target.pathname}${target.search}${target.hash}`
  } catch {
    return locationHeader
  }
}

async function probe(baseOrigin, path, method = 'GET') {
  const url = `${baseOrigin}${path}`
  const response = await fetch(url, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const bytes = Buffer.from(await response.arrayBuffer())
  return {
    status: response.status,
    headers: response.headers,
    contentType: normalizedContentType(response.headers),
    location: redirectTargetPath(response.headers.get('location'), baseOrigin),
    xRobotsTag: (response.headers.get('x-robots-tag') ?? '').trim().toLowerCase(),
    bytes,
    hash: sha256Hex(bytes),
  }
}

function summarizeResponse(entry) {
  const parts = [`${entry.status}`, entry.contentType || '(no content-type)']
  if (entry.status >= 300 && entry.status < 400 && entry.location) {
    parts.push(`-> ${entry.location}`)
  } else {
    parts.push(`sha256:${entry.hash.slice(0, 12)}`)
  }
  return parts.join(' ')
}

function isMarketing404(bodyText) {
  return MARKETING_404_MARKERS.some((marker) => bodyText.includes(marker))
}

function checkShowcasePageResponse(entry) {
  const reasons = []
  const body = entry.bytes.toString('utf8')
  if (entry.status !== 404) reasons.push(`expected status 404, got ${entry.status}`)
  if (!entry.contentType.startsWith('text/html')) {
    reasons.push(`expected text/html content-type, got "${entry.contentType}"`)
  }
  if (isMarketing404(body)) {
    reasons.push('received marketing 404 page instead of sruja-share')
  }
  if (!body.includes(SHOWCASE_DISABLED_PAGE_TEXT)) {
    reasons.push('missing sruja-share disabled-page text')
  }
  if (!entry.xRobotsTag.includes('noindex')) {
    reasons.push(`expected x-robots-tag: noindex, got "${entry.xRobotsTag}"`)
  }
  return reasons
}

function checkUnknownResponse(entry) {
  const reasons = []
  const body = entry.bytes.toString('utf8')
  if (entry.status !== 404) reasons.push(`expected status 404, got ${entry.status}`)
  if (entry.contentType.split(';')[0].trim() !== 'application/json') {
    reasons.push(`expected application/json content-type, got "${entry.contentType}"`)
  }
  if (isMarketing404(body) || entry.contentType.startsWith('text/html')) {
    reasons.push('received HTML 404 page instead of sruja-share JSON 404')
  }
  try {
    const parsed = JSON.parse(body)
    if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length !== 1 || parsed.error !== 'unknown') {
      reasons.push(`expected JSON {"error":"unknown"}, got a different JSON body`)
    }
  } catch {
    reasons.push(`body is not valid JSON`)
  }
  return reasons
}

function formatRow(path, liveText, previewText, result) {
  return `${path.padEnd(28)} | ${liveText.padEnd(46)} | ${previewText.padEnd(46)} | ${result}`
}

export async function verifyHostingPreview({
  previewOrigin,
  liveOrigin = DEFAULT_LIVE_ORIGIN,
  checkRule = true,
  log = (line) => process.stdout.write(`${line}\n`),
}) {
  const preview = normalizeBaseUrl(previewOrigin, 'preview')
  const live = normalizeBaseUrl(liveOrigin, 'live')
  const failures = []

  log(`Comparing preview ${preview} against live ${live}`)
  log(formatRow('Path', 'Live', 'Preview', 'Result'))
  log('-'.repeat(134))

  const pagePath = `/d/${SHOWCASE_PROBE_ID}`
  const paths = checkRule ? PARITY_PATHS : [...PARITY_PATHS, pagePath]
  for (const path of paths) {
    const [liveRes, previewRes] = await Promise.all([probe(live, path), probe(preview, path)])
    const reasons = []
    if (previewRes.status !== liveRes.status) {
      reasons.push(`status ${previewRes.status} != ${liveRes.status}`)
    }
    if (previewRes.contentType !== liveRes.contentType) {
      reasons.push(`content-type "${previewRes.contentType}" != "${liveRes.contentType}"`)
    }
    if (liveRes.status >= 300 && liveRes.status < 400 && previewRes.location !== liveRes.location) {
      reasons.push(`location "${previewRes.location}" != "${liveRes.location}"`)
    }
    if (liveRes.status === previewRes.status && previewRes.hash !== liveRes.hash) {
      reasons.push(`body hash ${previewRes.hash} != ${liveRes.hash}`)
    }
    if (path === '/' || path === '/home.css') {
      for (const name of securityHeaders) {
        if (liveRes.headers.get(name) !== previewRes.headers.get(name)) reasons.push(`${name} differs`)
      }
    }
    const ok = reasons.length === 0
    if (!ok) failures.push(`${path}: ${reasons.join('; ')}`)
    log(formatRow(path, summarizeResponse(liveRes), summarizeResponse(previewRes), ok ? 'PASS' : `FAIL (${reasons.join('; ')})`))
  }

  if (checkRule) {
    log('')
    log('Checking /d/** rewrite against sruja-share (SHOWCASE off):')
    const cardPath = `/d/${SHOWCASE_PROBE_ID}/card.png`
    const checks = [
      { path: pagePath, validate: checkShowcasePageResponse, expected: '404 text/html (share service)' },
      // The disabled page serves neutral HTML to browsers. OPTIONS reaches
      // the same route and returns the service's JSON error (showcase.ts).
      { path: pagePath, method: 'OPTIONS', validate: checkUnknownResponse, expected: '404 application/json {"error":"unknown"}' },
      { path: cardPath, validate: checkUnknownResponse, expected: '404 application/json {"error":"unknown"}' },
    ]
    for (const check of checks) {
      const label = `${check.method ?? 'GET'} ${check.path}`
      const entry = await probe(preview, check.path, check.method)
      const reasons = check.validate(entry)
      if (check.method === 'OPTIONS' && entry.status === 204) {
        reasons.push('This rehearsal requires SHOWCASE off. With SHOWCASE on, page OPTIONS returns 204.')
      }
      const ok = reasons.length === 0
      if (!ok) failures.push(`${label}: ${reasons.join('; ')}`)
      log(formatRow(label, check.expected, summarizeResponse(entry), ok ? 'PASS' : `FAIL (${reasons.join('; ')})`))
    }
  } else {
    log('')
    log('Compared the diagram page GET with live to verify rule removal (--no-rule).')
  }

  log('')
  if (failures.length > 0) {
    log(`FAILED (${failures.length} ${failures.length === 1 ? 'mismatch' : 'mismatches'})`)
    return { ok: false, failures }
  }
  const count = paths.length + (checkRule ? 3 : 0)
  log(`PASSED (${count}/${count} checks matched)`)
  return { ok: true, failures: [] }
}

function parseCliArgs(argv) {
  let previewOrigin = ''
  let liveOrigin = DEFAULT_LIVE_ORIGIN
  let checkRule = true

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--preview') {
      const value = argv[++i]
      if (!value) throw new Error('--preview requires a base URL')
      previewOrigin = value
    } else if (arg === '--live') {
      const value = argv[++i]
      if (!value) throw new Error('--live requires a base URL')
      liveOrigin = value
    } else if (arg === '--no-rule') {
      checkRule = false
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (!previewOrigin) {
    throw new Error('Usage: node scripts/verify-hosting-preview.mjs --preview <base url> [--live <base url>] [--no-rule]')
  }

  return { previewOrigin, liveOrigin, checkRule }
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  try {
    const args = parseCliArgs(process.argv.slice(2))
    const result = await verifyHostingPreview(args)
    if (!result.ok) process.exitCode = 1
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
