/*
 * Validates a built dist-home directory for the /docs/ site:
 * - canonical URLs and sitemap entries
 * - local internal links, fragments, stylesheets, scripts and images
 * - search index validity, target resolution and contributor exclusions
 * - strict CSP compatibility (no inline executable scripts)
 * - non-collision with the 16-char showcase route shape (#1500)
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONTRIBUTOR_EXCLUDED_PATTERNS, DOCS_PAGES, SITE_ORIGIN, markdownSourceFor, pageUrlPath } from '../docs-site/manifest.mjs'

const SHOWCASE_SEGMENT_RE = /^[a-z0-9]{16}$/

function collectHtmlFiles(dir, prefix = '') {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    const full = join(dir, entry.name)
    if (entry.isDirectory()) results.push(...collectHtmlFiles(full, rel))
    else if (entry.isFile() && entry.name.endsWith('.html')) results.push(rel)
  }
  return results
}

function extractIds(html) {
  const ids = new Set()
  for (const match of html.matchAll(/\bid="([^"]+)"/gi)) ids.add(match[1])
  return ids
}

const ATTR_ENTITIES = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
}

function decodeAttr(value) {
  return String(value ?? '').replace(/&(?:amp|quot|#39|apos);/g, (entity) => ATTR_ENTITIES[entity])
}

function findTagEnd(html, startIndex) {
  let quote = ''
  for (let i = startIndex + 1; i < html.length; i++) {
    const ch = html[i]
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }
  return -1
}

function findScriptElements(html) {
  const lower = html.toLowerCase()
  const scripts = []
  let pos = 0
  while (pos < html.length) {
    const openStart = lower.indexOf('<script', pos)
    if (openStart === -1) break
    const afterName = html[openStart + 7] ?? ''
    if (afterName !== '>' && afterName !== '/' && !/\s/.test(afterName)) {
      pos = openStart + 7
      continue
    }
    const openEnd = findTagEnd(html, openStart)
    if (openEnd === -1) {
      scripts.push({ attrs: html.slice(openStart + 7), body: '', unclosed: true })
      break
    }
    const attrs = html.slice(openStart + 7, openEnd)
    let closeStart = -1
    let searchPos = openEnd + 1
    while (searchPos < html.length) {
      const candidate = lower.indexOf('</script', searchPos)
      if (candidate === -1) break
      const afterClose = html[candidate + 8] ?? ''
      if (afterClose === '>' || /\s/.test(afterClose)) {
        closeStart = candidate
        break
      }
      searchPos = candidate + 8
    }
    if (closeStart === -1) {
      scripts.push({ attrs, body: html.slice(openEnd + 1), unclosed: true })
      break
    }
    const closeEnd = findTagEnd(html, closeStart)
    scripts.push({ attrs, body: html.slice(openEnd + 1, closeStart), unclosed: false })
    pos = closeEnd === -1 ? html.length : closeEnd + 1
  }
  return scripts
}

function stripQueryAndHash(raw) {
  const hashIdx = raw.indexOf('#')
  const beforeHash = hashIdx === -1 ? raw : raw.slice(0, hashIdx)
  const hash = hashIdx === -1 ? '' : raw.slice(hashIdx + 1)
  const queryIdx = beforeHash.indexOf('?')
  const pathname = queryIdx === -1 ? beforeHash : beforeHash.slice(0, queryIdx)
  return { pathname, hash }
}

function isContributorExcludedSource(sourcePath) {
  return CONTRIBUTOR_EXCLUDED_PATTERNS.some((pattern) => {
    if (pattern.endsWith('/')) {
      const directory = pattern.slice(0, -1)
      return sourcePath === directory || sourcePath.startsWith(`${directory}/`)
    }
    return sourcePath === pattern
  })
}

function resolveLocalFile(distDir, currentRelHtml, rawPath) {
  const { pathname, hash } = stripQueryAndHash(decodeAttr(rawPath))
  const currentUrlDir = '/' + posix.dirname(currentRelHtml).replace(/^\.$/, '')
  const joined = pathname
    ? pathname.startsWith('/')
      ? posix.normalize(pathname)
      : posix.normalize(posix.join(currentUrlDir, pathname))
    : '/' + currentRelHtml
  const rel = joined.replace(/^\/+/, '')
  let candidate = join(distDir, rel)
  if (existsSync(candidate) && statSync(candidate).isDirectory()) {
    candidate = join(candidate, 'index.html')
  } else if (!existsSync(candidate) && !rel.endsWith('.html')) {
    const indexCandidate = join(distDir, rel, 'index.html')
    if (existsSync(indexCandidate)) candidate = indexCandidate
  }
  return { candidate, hash, resolvedPath: joined }
}

function checkLocalRef({ distDir, htmlCache, currentRelHtml, rawUrl, kind, errors }) {
  const url = rawUrl.trim()
  if (!url || /^(https?:|mailto:|tel:|data:)/i.test(url)) return
  const { candidate, hash, resolvedPath } = resolveLocalFile(distDir, currentRelHtml, url)
  if (!existsSync(candidate) || !statSync(candidate).isFile()) {
    errors.push(`${currentRelHtml}: broken ${kind} target "${url}" (resolved to ${resolvedPath})`)
    return
  }
  if (hash && candidate.endsWith('.html')) {
    let ids = htmlCache.get(candidate)
    if (!ids) {
      ids = extractIds(readFileSync(candidate, 'utf8'))
      htmlCache.set(candidate, ids)
    }
    if (!ids.has(decodeURIComponent(hash))) {
      errors.push(`${currentRelHtml}: broken fragment "#${hash}" in "${url}"`)
    }
  }
}

/**
 * Checks the built dist-home directory and returns an array of error strings.
 * @param {string} distDir
 * @returns {string[]}
 */
export function checkDocsBuild(distDir) {
  const root = resolve(distDir)
  const errors = []
  const htmlCache = new Map()

  if (!existsSync(root)) {
    return [`Build directory does not exist: ${root}`]
  }

  // Ensure no top-level route collides with the #1500 16-char showcase pattern.
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (SHOWCASE_SEGMENT_RE.test(entry.name)) {
      errors.push(`Top-level route "${entry.name}" collides with the 16-char showcase pattern`)
    }
  }

  const sitemapPath = join(root, 'sitemap.xml')
  if (!existsSync(sitemapPath)) {
    errors.push('Missing sitemap.xml in dist-home')
  }
  const sitemapXml = existsSync(sitemapPath) ? readFileSync(sitemapPath, 'utf8') : ''
  const sitemapUrls = [...sitemapXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])
  const sitemapCounts = new Map()
  for (const loc of sitemapUrls) {
    sitemapCounts.set(loc, (sitemapCounts.get(loc) ?? 0) + 1)
  }

  for (const page of DOCS_PAGES) {
    const urlPath = pageUrlPath(page.slug)
    const expectedCanonical = `${SITE_ORIGIN}${urlPath}`
    const htmlRel = urlPath.slice(1) + 'index.html'
    const htmlFull = join(root, htmlRel)
    if (!existsSync(htmlFull)) {
      errors.push(`Missing docs page output: ${htmlRel}`)
      continue
    }
    if (sitemapCounts.get(expectedCanonical) !== 1) {
      errors.push(`Sitemap must contain "${expectedCanonical}" exactly once (found ${sitemapCounts.get(expectedCanonical) ?? 0})`)
    }
    const html = readFileSync(htmlFull, 'utf8')
    if (!html.includes(`rel="canonical" href="${expectedCanonical}"`)) {
      errors.push(`${htmlRel}: missing or mismatched canonical URL (expected ${expectedCanonical})`)
    }
  }

  const documentIndexPath = join(root, 'docs/document-index.json')
  if (!existsSync(documentIndexPath)) {
    errors.push('Missing docs/document-index.json')
  } else {
    let documentIndex
    let parsedDocumentIndex = false
    try {
      documentIndex = JSON.parse(readFileSync(documentIndexPath, 'utf8'))
      parsedDocumentIndex = true
    } catch {
      errors.push('Invalid JSON in docs/document-index.json')
    }
    if (parsedDocumentIndex && (documentIndex === null || typeof documentIndex !== 'object' || Array.isArray(documentIndex))) {
      errors.push('docs/document-index.json must contain an object')
    } else if (parsedDocumentIndex) {
      if (documentIndex.schemaVersion !== 1) {
        errors.push('docs/document-index.json must use schemaVersion 1')
      }
      if (!Array.isArray(documentIndex.documents)) {
        errors.push('docs/document-index.json must have a documents array')
      } else {
        if (documentIndex.documents.length !== DOCS_PAGES.length) {
          errors.push(`docs/document-index.json must list ${DOCS_PAGES.length} curated pages`)
        }
        for (const page of DOCS_PAGES) {
          const canonicalUrl = `${SITE_ORIGIN}${pageUrlPath(page.slug)}`
          const matches = documentIndex.documents.filter((entry) => entry?.canonicalUrl === canonicalUrl)
          if (matches.length !== 1) {
            errors.push(`document-index.json: expected one entry for ${canonicalUrl}`)
            continue
          }
          const entry = matches[0]
          if (entry.title !== page.title || entry.group !== page.group) {
            errors.push(`document-index.json: metadata does not match manifest for ${canonicalUrl}`)
          }
          const expectedSource = markdownSourceFor(page)
          const sourceMatches = expectedSource === null
            ? entry.markdownSource === null || entry.markdownSource === undefined
            : entry.markdownSource?.path === expectedSource.path && entry.markdownSource?.url === expectedSource.url
          if (!sourceMatches) {
            errors.push(`document-index.json: Markdown source does not match manifest for ${canonicalUrl}`)
          }
          if (typeof entry.markdownSource?.path === 'string' && isContributorExcludedSource(entry.markdownSource.path)) {
            errors.push(`document-index.json: contributor material leaked from "${entry.markdownSource.path}"`)
          }
        }
        for (const entry of documentIndex.documents) {
          if (!DOCS_PAGES.some((page) => `${SITE_ORIGIN}${pageUrlPath(page.slug)}` === entry?.canonicalUrl)) {
            errors.push(`document-index.json: unexpected unlisted page "${String(entry?.canonicalUrl)}"`)
          }
        }
      }
    }
  }

  const docsDir = join(root, 'docs')
  if (!existsSync(docsDir)) {
    errors.push('Missing docs/ directory in dist-home')
    return errors
  }

  const docsHtmlFiles = collectHtmlFiles(docsDir, 'docs')
  for (const rel of docsHtmlFiles) {
    const full = join(root, rel)
    const html = readFileSync(full, 'utf8')
    htmlCache.set(full, extractIds(html))

    // Strict CSP check: no executable inline scripts (only application/ld+json allowed).
    for (const script of findScriptElements(html)) {
      const hasSrc = /\bsrc\s*=/i.test(script.attrs)
      const isJsonLd = /type\s*=\s*["']application\/ld\+json["']/i.test(script.attrs)
      if (script.unclosed) {
        errors.push(`${rel}: unclosed <script> tag violates sruja-home CSP`)
      } else if (!hasSrc && !isJsonLd && script.body.trim().length > 0) {
        errors.push(`${rel}: inline executable <script> violates sruja-home CSP`)
      }
    }

    // Check links, images, stylesheets and external scripts.
    for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi)) {
      checkLocalRef({ distDir: root, htmlCache, currentRelHtml: rel, rawUrl: match[1], kind: 'link', errors })
    }
    for (const match of html.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/gi)) {
      checkLocalRef({ distDir: root, htmlCache, currentRelHtml: rel, rawUrl: match[1], kind: 'image', errors })
    }
    for (const match of html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]*)"/gi)) {
      checkLocalRef({ distDir: root, htmlCache, currentRelHtml: rel, rawUrl: match[1], kind: 'stylesheet', errors })
    }
    for (const match of html.matchAll(/<script\b[^>]*\bsrc="([^"]*)"/gi)) {
      checkLocalRef({ distDir: root, htmlCache, currentRelHtml: rel, rawUrl: match[1], kind: 'script', errors })
    }
  }

  // Validate search index entries, target fragments and contributor exclusions.
  const searchIndexPath = join(docsDir, 'search-index.json')
  if (!existsSync(searchIndexPath)) {
    errors.push('Missing docs/search-index.json')
  } else {
    let entries
    try {
      entries = JSON.parse(readFileSync(searchIndexPath, 'utf8'))
    } catch {
      errors.push('Invalid JSON in docs/search-index.json')
      entries = []
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      errors.push('docs/search-index.json must be a non-empty array')
    } else {
      const allowedPrefixes = DOCS_PAGES.map((page) => pageUrlPath(page.slug))
      for (const entry of entries) {
        if (typeof entry.url !== 'string' || !entry.url.startsWith('/docs/')) {
          errors.push(`search-index.json: invalid URL "${String(entry.url)}"`)
          continue
        }
        const { pathname } = stripQueryAndHash(entry.url)
        if (!allowedPrefixes.includes(pathname)) {
          errors.push(`search-index.json: unexpected unlisted page "${entry.url}"`)
        }
        for (const excluded of CONTRIBUTOR_EXCLUDED_PATTERNS) {
          const isDir = excluded.endsWith('/')
          const slug = excluded.replace(/^docs\//, '').replace(/\.md$/, '').replace(/\/$/, '').toLowerCase()
          const pathLower = pathname.toLowerCase()
          const isDocsPath = excluded.startsWith('docs/')
          const leaked = isDir || isDocsPath
            ? pathLower === `/docs/${slug}/` || pathLower.startsWith(`/docs/${slug}/`)
            : pathLower === `/docs/${slug}/`
          if (leaked) {
            errors.push(`search-index.json: contributor material leaked into index ("${entry.url}")`)
          }
        }
        checkLocalRef({ distDir: root, htmlCache, currentRelHtml: 'docs/index.html', rawUrl: entry.url, kind: 'search entry', errors })
      }
    }
  }

  return errors
}

if (import.meta.main) {
  const defaultDist = fileURLToPath(new URL('../dist-home', import.meta.url))
  const target = process.argv[2] ? resolve(process.argv[2]) : defaultDist
  const errors = checkDocsBuild(target)
  if (errors.length > 0) {
    process.stderr.write(`Docs link check failed (${errors.length} ${errors.length === 1 ? 'issue' : 'issues'}):\n`)
    for (const err of errors) process.stderr.write(`  - ${err}\n`)
    process.exitCode = 1
  } else {
    process.stdout.write(`Docs check passed for ${target} (${DOCS_PAGES.length} pages)\n`)
  }
}
