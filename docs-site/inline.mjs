/*
 * Inline Markdown helpers and link/image resolution for the Sruja docs renderer.
 * Inline code spans are stashed first so literal Markdown examples like
 * `![alt](path)` are never rewritten or treated as images.
 */

import { basename, extname, posix } from 'node:path'
import { DOCS_SOURCE_TO_SLUG, REPO_BLOB_BASE, REPO_TREE_BASE, pageUrlPath } from './manifest.mjs'

const KNOWN_REPO_DIRS = new Set(['examples/project-links'])

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function slugifyHeading(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
}

export function stripInlineMarkdown(text) {
  return String(text ?? '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
    .replace(/(^|[^\w_])_([^_\n]+)_(?![\w_])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

function splitHash(url) {
  const hashIndex = url.indexOf('#')
  if (hashIndex === -1) return { path: url, hash: '' }
  return { path: url.slice(0, hashIndex), hash: url.slice(hashIndex) }
}

export function resolveDocLink(rawHref, sourceFile, context) {
  const href = rawHref.trim()
  if (
    !href ||
    href.startsWith('#') ||
    href.startsWith('http://') ||
    href.startsWith('https://') ||
    href.startsWith('mailto:') ||
    href.startsWith('/')
  ) {
    return href
  }
  const { path, hash } = splitHash(href)
  if (!path) return hash
  const baseDir = posix.dirname(sourceFile)
  const resolved = posix.normalize(posix.join(baseDir, path))
  if (resolved.startsWith('..')) return href
  const targetSlug = DOCS_SOURCE_TO_SLUG.get(resolved)
  if (targetSlug !== undefined) return `${pageUrlPath(targetSlug)}${hash}`
  const cleanRepoPath = resolved.replace(/\/+$/, '')
  const isDirectory =
    resolved.endsWith('/') ||
    KNOWN_REPO_DIRS.has(cleanRepoPath) ||
    (!extname(resolved) && context?.isDirectory?.(resolved))
  if (isDirectory) return `${REPO_TREE_BASE}${cleanRepoPath}${hash}`
  return `${REPO_BLOB_BASE}${cleanRepoPath}${hash}`
}

function resolveDocImage(rawSrc, sourceFile, images) {
  const src = rawSrc.trim()
  if (!src || src.startsWith('http://') || src.startsWith('https://') || src.startsWith('/')) {
    return src
  }
  const baseDir = posix.dirname(sourceFile)
  const resolved = posix.normalize(posix.join(baseDir, src))
  if (resolved.startsWith('..')) return src
  const fileName = basename(resolved)
  images.set(resolved, fileName)
  return `/docs/assets/${fileName}`
}

function formatEmphasis(text) {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w_])_([^_\n]+)_(?![\w_])/g, '$1<em>$2</em>')
}

export function renderInline(rawText, sourceFile, context, images) {
  const tokens = []
  const stash = (html) => {
    const id = `\u0000T${tokens.length}\u0000`
    tokens.push(html)
    return id
  }

  // Protect inline code spans first (supports multi-backtick fences).
  let text = String(rawText).replace(/(`+)([\s\S]*?)\1/g, (_match, _ticks, code) => {
    const trimmed = code.startsWith(' ') && code.endsWith(' ') && code.trim() ? code.slice(1, -1) : code
    return stash(`<code>${escapeHtml(trimmed)}</code>`)
  })

  // Escape raw HTML in prose before introducing safe tags.
  text = escapeHtml(text)

  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt, rawSrc) => {
    const src = resolveDocImage(rawSrc.replaceAll('&amp;', '&'), sourceFile, images)
    return stash(`<img src="${escapeHtml(src)}" alt="${alt}" loading="lazy" />`)
  })

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label, rawHref) => {
    const resolved = resolveDocLink(rawHref.replaceAll('&amp;', '&'), sourceFile, context)
    const isExternal = resolved.startsWith('http://') || resolved.startsWith('https://')
    const rel = isExternal ? ' rel="noopener noreferrer"' : ''
    return stash(`<a href="${escapeHtml(resolved)}"${rel}>${formatEmphasis(label)}</a>`)
  })

  text = formatEmphasis(text)

  for (let i = tokens.length - 1; i >= 0; i--) {
    const replacement = tokens[i]
    text = text.replaceAll(`\u0000T${i}\u0000`, () => replacement)
  }
  return text
}
