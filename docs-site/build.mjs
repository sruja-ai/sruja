/*
 * Builds the searchable Sruja documentation site under /docs/.
 * Can run standalone (`node docs-site/build.mjs`) or be imported by scripts/build-home.mjs.
 * Zero third-party dependencies and zero network access required.
 */

import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOCS_PAGES, pageFsDir, pageUrlPath } from './manifest.mjs'
import { escapeHtml, renderMarkdown, stripInlineMarkdown } from './markdown.mjs'
import { renderDocsPage } from './template.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const DEFAULT_REPO_ROOT = resolve(HERE, '..')

function addAnchorsToHtmlSections(html) {
  return html.replace(/<section\s+id="([^"]+)">\s*<h2>([\s\S]*?)<\/h2>/gi, (_match, id, inner) => {
    const plain = inner.replace(/<[^>]+>/g, '').trim()
    const anchor = `<a class="docs-anchor" href="#${escapeHtml(id)}" aria-label="Link to ${escapeHtml(plain)}">#</a>`
    return `<section id="${escapeHtml(id)}">\n    <h2 id="${escapeHtml(id)}-heading">${inner}${anchor}</h2>`
  })
}

function htmlToPlainText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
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
  for (const match of html.matchAll(/<section\s+id="([^"]+)">\s*<h2>([\s\S]*?)<\/h2>/gi)) {
    headings.push({ level: 2, id: match[1], text: htmlToPlainText(match[2]) })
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

  for (const page of DOCS_PAGES) {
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

    const urlPath = pageUrlPath(page.slug)
    pagePaths.push(urlPath.slice(1))

    for (const section of sections) {
      const text = stripInlineMarkdown(section.text).slice(0, 1400)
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
    for (const [srcRel, fileName] of copiedImages) {
      const srcFull = join(repoRoot, srcRel)
      const info = await stat(srcFull)
      if (!info.isFile()) {
        throw new Error(`Docs image is not a file: ${srcRel}`)
      }
      await cp(srcFull, join(assetsDir, fileName))
    }
  }

  await writeFile(join(docsOut, 'search-index.json'), JSON.stringify(searchIndex))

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
