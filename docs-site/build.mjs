/*
 * Builds the searchable Sruja documentation site under /docs/.
 * Can run standalone (`node docs-site/build.mjs`) or be imported by scripts/build-home.mjs.
 * Zero third-party dependencies and zero network access required.
 */

import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOCS_PAGES, markdownSourceFor, pageFsDir, pageUrlPath, SITE_ORIGIN } from './manifest.mjs'
import { escapeHtml, renderMarkdown, stripInlineMarkdown } from './markdown.mjs'
import { renderDocsPage } from './template.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const DEFAULT_REPO_ROOT = resolve(HERE, '..')

const HTML_ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
}

function decodeEntitiesSinglePass(value) {
  return String(value ?? '').replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp);/g, (entity) => HTML_ENTITIES[entity])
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

function findClosingTagStart(html, fromIndex, tagName) {
  const lower = html.toLowerCase()
  const needle = `</${tagName.toLowerCase()}`
  let pos = fromIndex
  while (pos < html.length) {
    const idx = lower.indexOf(needle, pos)
    if (idx === -1) return -1
    const after = html[idx + needle.length] ?? ''
    if (after === '>' || /\s/.test(after)) return idx
    pos = idx + needle.length
  }
  return -1
}

/**
 * Extracts plain text from HTML using a state-machine scan rather than regex tag filtering.
 * Skips script/style bodies (including closing tags with whitespace before `>`)
 * and decodes entities in a single pass.
 * @param {string} html
 * @returns {string}
 */
export function htmlToPlainText(html) {
  const src = String(html ?? '')
  const out = []
  let i = 0
  while (i < src.length) {
    if (src[i] === '<') {
      if (src.startsWith('<!--', i)) {
        const commentEnd = src.indexOf('-->', i + 4)
        if (commentEnd === -1) break
        i = commentEnd + 3
        out.push(' ')
        continue
      }
      const lower = src.slice(i, i + 10).toLowerCase()
      const skipTag =
        lower.startsWith('<script') && /[\s/>]/.test(src[i + 7] ?? '')
          ? 'script'
          : lower.startsWith('<style') && /[\s/>]/.test(src[i + 6] ?? '')
            ? 'style'
            : null
      if (skipTag) {
        const openEnd = findTagEnd(src, i)
        if (openEnd === -1) break
        const closeStart = findClosingTagStart(src, openEnd + 1, skipTag)
        if (closeStart === -1) break
        const closeEnd = findTagEnd(src, closeStart)
        i = closeEnd === -1 ? src.length : closeEnd + 1
        out.push(' ')
        continue
      }
      const tagEnd = findTagEnd(src, i)
      if (tagEnd === -1) break
      i = tagEnd + 1
      out.push(' ')
      continue
    }
    out.push(src[i])
    i++
  }
  return decodeEntitiesSinglePass(out.join('')).replace(/\s+/g, ' ').trim()
}

function addAnchorsToHtmlSections(html) {
  return html.replace(/<section\s+id="([^"]+)">\s*<h2>([\s\S]*?)<\/h2>/gi, (_match, id, inner) => {
    const plain = htmlToPlainText(inner)
    const anchor = `<a class="docs-anchor" href="#${escapeHtml(id)}" aria-label="Link to ${escapeHtml(plain)}">#</a>`
    return `<section id="${escapeHtml(id)}">\n    <h2 id="${escapeHtml(id)}-heading">${inner}${anchor}</h2>`
  })
}

function extractHtmlSections(html, fallbackTitle) {
  const sections = []
  const matches = [...html.matchAll(/<section\s+id="([^"]+)">([\s\S]*?)<\/section>/gi)]
  for (const match of matches) {
    const id = match[1]
    const body = match[2]
    const headingMatch = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(body)
    const heading = headingMatch ? htmlToPlainText(headingMatch[1]) : fallbackTitle
    const text = htmlToPlainText(body.replace(/<h2[^>]*>[\s\S]*?<\/h2>/i, ''))
    sections.push({ id, heading, text })
  }
  if (sections.length === 0) {
    sections.push({ id: '', heading: fallbackTitle, text: htmlToPlainText(html) })
  }
  return sections
}

function makeSnippet(text, maxLen = 200) {
  if (text.length <= maxLen) return text
  const cut = text.slice(0, maxLen)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

function extractLandingToc(html) {
  const headings = []
  const seen = new Set()
  for (const match of html.matchAll(/<section\s+id="([^"]+)">\s*<h2>([\s\S]*?)<\/h2>|<h2\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/gi)) {
    const id = match[1] ?? match[3]
    const inner = match[2] ?? match[4]
    if (!id || seen.has(id)) continue
    seen.add(id)
    headings.push({ level: 2, id, text: htmlToPlainText(inner) })
  }
  return headings
}

/**
 * Builds the docs pages, stylesheet, script, copied images and search index.
 * @param {{ repoRoot?: string, outDir: string, standalone?: boolean }} options
 * @returns {Promise<string[]>} Built URL paths relative to site root (e.g. 'docs/', 'docs/concepts/').
 */
export async function buildDocs({ repoRoot = DEFAULT_REPO_ROOT, outDir, standalone = false }) {
  const docsOut = resolve(outDir)
  await rm(docsOut, { recursive: true, force: true })
  await mkdir(docsOut, { recursive: true })

  const searchIndex = []
  const copiedImages = new Map()
  const pagePaths = []
  const context = {
    isDirectory(repoPath) {
      const fullPath = join(repoRoot, repoPath)
      return existsSync(fullPath) && statSync(fullPath).isDirectory()
    },
  }

  const seenUrls = new Set()
  for (const page of DOCS_PAGES) {
    const urlPath = pageUrlPath(page.slug)
    if (seenUrls.has(urlPath)) {
      throw new Error(`Duplicate docs canonical URL: ${urlPath}`)
    }
    seenUrls.add(urlPath)
    const sourcePath = join(repoRoot, page.source)
    const raw = await readFile(sourcePath, 'utf8')
    let contentHtml = ''
    let headings = []
    let sections = []

    if (page.format === 'html') {
      headings = extractLandingToc(raw)
      contentHtml = addAnchorsToHtmlSections(raw)
      sections = extractHtmlSections(raw, page.title)
    } else {
      const rendered = renderMarkdown(raw, page.source, context)
      contentHtml = rendered.html
      // A renamed section may still be linked from an older release or bookmark.
      for (const [oldId, newId] of Object.entries(page.previousSections ?? {})) {
        if (rendered.headings.some((heading) => heading.id === oldId)) continue
        const target = `id="${escapeHtml(newId)}">`
        contentHtml = contentHtml.replace(target, () => `${target}<span id="${escapeHtml(oldId)}" class="docs-bookmark"></span>`)
      }
      headings = rendered.headings
      sections = rendered.sections
      for (const [srcRel, fileName] of rendered.images) {
        copiedImages.set(srcRel, fileName)
      }
    }

    const fullHtml = renderDocsPage({ page, contentHtml, headings })
    const targetDir = join(docsOut, pageFsDir(page.slug))
    await mkdir(targetDir, { recursive: true })
    await writeFile(join(targetDir, 'index.html'), fullHtml)

    pagePaths.push(urlPath.slice(1))

    for (const section of sections) {
      const text = stripInlineMarkdown(section.text)
      if (!text && !section.heading) continue
      searchIndex.push({
        title: page.navLabel,
        pageTitle: page.title,
        group: page.group,
        heading: section.heading || page.title,
        url: section.id ? `${urlPath}#${section.id}` : urlPath,
        snippet: makeSnippet(text, 200),
        text,
      })
    }
  }

  await cp(join(HERE, 'docs.css'), join(docsOut, 'docs.css'))
  await cp(join(HERE, 'docs.js'), join(docsOut, 'docs.js'))

  if (copiedImages.size > 0) {
    const assetsDir = join(docsOut, 'assets')
    await mkdir(assetsDir, { recursive: true })
    const allowedDocsRoot = resolve(repoRoot, 'docs')
    for (const [srcRel, fileName] of copiedImages) {
      const srcFull = resolve(repoRoot, srcRel)
      if (!srcFull.startsWith(allowedDocsRoot + sep)) {
        throw new Error(`Docs image escapes docs/: ${srcRel}`)
      }
      const info = await stat(srcFull)
      if (!info.isFile()) {
        throw new Error(`Docs image is not a file: ${srcRel}`)
      }
      await cp(srcFull, join(assetsDir, fileName))
    }
  }

  await writeFile(join(docsOut, 'search-index.json'), JSON.stringify(searchIndex))
  const documentIndex = {
    schemaVersion: 1,
    documents: DOCS_PAGES.map((page) => ({
      title: page.title,
      group: page.group,
      canonicalUrl: `${SITE_ORIGIN}${pageUrlPath(page.slug)}`,
      markdownSource: markdownSourceFor(page),
    })),
  }
  await writeFile(join(docsOut, 'document-index.json'), JSON.stringify(documentIndex))

  if (standalone) {
    // Allow previewing docs-site/dist directly on localhost with /home.css, fonts and logo.
    const siteRoot = dirname(docsOut)
    await cp(join(repoRoot, 'site/home.css'), join(siteRoot, 'home.css'))
    await cp(join(repoRoot, 'site/fonts'), join(siteRoot, 'fonts'), { recursive: true })
    await cp(join(repoRoot, 'site/images'), join(siteRoot, 'images'), { recursive: true })
    await cp(join(repoRoot, 'public/favicon.ico'), join(siteRoot, 'favicon.ico'))
    await cp(join(repoRoot, 'public/favicon.svg'), join(siteRoot, 'favicon.svg'))
  }

  return pagePaths
}

function parseOutArg(argv) {
  const index = argv.indexOf('--out')
  if (index !== -1 && argv[index + 1]) return argv[index + 1]
  return null
}

if (import.meta.main) {
  const requested = parseOutArg(process.argv.slice(2))
  const standalone = !requested
  const outDir = requested ? resolve(requested) : join(HERE, 'dist/docs')
  const paths = await buildDocs({ outDir, standalone })
  process.stdout.write(`Built ${paths.length} docs pages to ${outDir}\n`)
}
