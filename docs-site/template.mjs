/*
 * HTML shell renderer for the Sruja docs site (/docs/).
 * Reuses the site header, footer, font preload and design tokens from home.css.
 * Emits zero inline executable scripts so it runs under sruja-home's strict CSP.
 */

import {
  APP_ORIGIN,
  DOCS_BASE,
  DOCS_GROUPS,
  DOCS_PAGES,
  DOCS_RESOURCES,
  REPO_BLOB_BASE,
  SITE_ORIGIN,
  markdownSourceFor,
  pageUrlPath,
} from './manifest.mjs'
import { escapeHtml } from './markdown.mjs'

function structuredData(page, canonicalUrl) {
  const crumbs = [
    ['Sruja', `${SITE_ORIGIN}/`],
    ['Docs', `${SITE_ORIGIN}${DOCS_BASE}`],
  ]
  if (page.slug) {
    crumbs.push([page.navLabel, canonicalUrl])
  }
  const graph = [
    {
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([name, item], index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name,
        item,
      })),
    },
  ]
  if (page.slug) {
    graph.push({
      '@type': 'Article',
      headline: page.title,
      description: page.description,
      url: canonicalUrl,
      author: { '@type': 'Organization', name: 'Sruja', url: `${SITE_ORIGIN}/` },
    })
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')
}

function renderSidebarNav(currentSlug) {
  const groupSections = DOCS_GROUPS.map((group) => {
    const pages = DOCS_PAGES.filter((page) => page.group === group)
    if (pages.length === 0) return ''
    const items = pages
      .map((page) => {
        const href = pageUrlPath(page.slug)
        const active = page.slug === currentSlug ? ' aria-current="page"' : ''
        return `            <li><a href="${escapeHtml(href)}"${active}>${escapeHtml(page.navLabel)}</a></li>`
      })
      .join('\n')
    return `        <div class="docs-nav__group">
          <p class="docs-nav__label">${escapeHtml(group)}</p>
          <ul>
${items}
          </ul>
        </div>`
  }).filter(Boolean)

  if (DOCS_RESOURCES.length > 0) {
    const resourceItems = DOCS_RESOURCES.map((item) => {
      const rel = item.external ? ' rel="noopener noreferrer"' : ''
      return `            <li><a href="${escapeHtml(item.href)}"${rel}>${escapeHtml(item.label)}</a></li>`
    }).join('\n')
    groupSections.push(`        <div class="docs-nav__group">
          <p class="docs-nav__label">Resources</p>
          <ul>
${resourceItems}
          </ul>
        </div>`)
  }

  return groupSections.join('\n')
}

function renderToc(headings) {
  if (!headings || headings.length < 2) return ''
  const items = headings
    .map((h) => `          <li class="docs-toc__l${h.level}"><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`)
    .join('\n')
  return `      <aside class="docs-toc" aria-label="On this page">
        <p class="docs-toc__title">On this page</p>
        <ul>
${items}
        </ul>
      </aside>`
}

function renderPager(currentSlug) {
  const index = DOCS_PAGES.findIndex((page) => page.slug === currentSlug)
  const prev = index > 0 ? DOCS_PAGES[index - 1] : null
  const next = index >= 0 && index < DOCS_PAGES.length - 1 ? DOCS_PAGES[index + 1] : null
  if (!prev && !next) return ''
  const prevHtml = prev
    ? `<a class="docs-pager__link docs-pager__prev" href="${escapeHtml(pageUrlPath(prev.slug))}"><span class="docs-pager__dir">Previous</span><span class="docs-pager__title">${escapeHtml(prev.navLabel)}</span></a>`
    : '<span></span>'
  const nextHtml = next
    ? `<a class="docs-pager__link docs-pager__next" href="${escapeHtml(pageUrlPath(next.slug))}"><span class="docs-pager__dir">Next</span><span class="docs-pager__title">${escapeHtml(next.navLabel)}</span></a>`
    : '<span></span>'
  return `        <nav class="docs-pager" aria-label="Documentation pagination">
          ${prevHtml}
          ${nextHtml}
        </nav>`
}

function renderSearchDialog() {
  return `    <dialog class="docs-search-dialog" id="docs-search-dialog" aria-labelledby="docs-search-title">
      <div class="docs-search-dialog__box">
        <div class="docs-search-dialog__head">
          <label class="sr-only" id="docs-search-title" for="docs-search-input">Search documentation</label>
          <svg class="docs-search-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input id="docs-search-input" type="search" autocomplete="off" spellcheck="false" placeholder="Search Sruja docs…" aria-controls="docs-search-results" aria-autocomplete="list" />
          <button type="button" class="docs-search-close" id="docs-search-close" aria-label="Close search">Esc</button>
        </div>
        <p class="sr-only" id="docs-search-status" role="status" aria-live="polite"></p>
        <ul class="docs-search-results" id="docs-search-results" role="listbox" aria-label="Search results"></ul>
        <p class="docs-search-hint">Use <kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close. Searches published user guides only.</p>
      </div>
    </dialog>`
}

export function renderDocsPage({ page, contentHtml, headings }) {
  const path = pageUrlPath(page.slug)
  const canonicalUrl = `${SITE_ORIGIN}${path}`
  const fullTitle = `${page.title} | Sruja`
  const safeTitle = escapeHtml(fullTitle)
  const safeDesc = escapeHtml(page.description)
  const safeCanonical = escapeHtml(canonicalUrl)
  const editUrl = `${REPO_BLOB_BASE}${page.source}`
  const markdownSource = markdownSourceFor(page)
  const markdownLink = markdownSource
    ? `<a href="${escapeHtml(markdownSource.url)}" rel="noopener noreferrer">View Markdown source</a>`
    : ''
  const isLanding = page.slug === ''
  const breadcrumb = isLanding
    ? `<span>Docs</span>`
    : `<a href="${DOCS_BASE}">Docs</a> <span aria-hidden="true">/</span> <span>${escapeHtml(page.group)}</span> <span aria-hidden="true">/</span> <span>${escapeHtml(page.navLabel)}</span>`

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    <script type="application/ld+json">${structuredData(page, canonicalUrl)}</script>
    <meta name="description" content="${safeDesc}" />
    <link rel="canonical" href="${safeCanonical}" />
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta name="theme-color" content="#4F46E5" />
    <meta property="og:type" content="${isLanding ? 'website' : 'article'}" />
    <meta property="og:url" content="${safeCanonical}" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:image" content="${SITE_ORIGIN}/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Sruja: draw your system, spot the risks, review changes together." />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="preload" href="/fonts/space-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/home.css" />
    <link rel="stylesheet" href="/docs/docs.css" />
    <script src="/docs/docs.js" defer></script>
  </head>
  <body class="docs-body">
    <a class="skip" href="#main">Skip to content</a>
    <header class="bar docs-topbar">
      <a class="bar__logo" href="/"><img src="/images/sruja-logo.svg" alt="Sruja" width="106" height="40" /></a>
      <nav aria-label="Main">
        <a class="bar__link" href="/features/">Features</a>
        <a class="bar__link" href="/examples/">Examples</a>
        <a class="bar__link" href="/system-design-review-checklist/">Checklist</a>
        <a class="bar__link" href="/docs/" aria-current="page">Docs</a>
        <a class="button button--small" href="${APP_ORIGIN}/">Open Sruja</a>
      </nav>
    </header>

    <div class="docs-toolbar">
      <button type="button" class="docs-menu-btn" id="docs-menu-btn" aria-expanded="false" aria-controls="docs-sidebar">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <span>Docs menu</span>
      </button>
      <nav class="docs-breadcrumb" aria-label="Breadcrumb">${breadcrumb}</nav>
      <button type="button" class="docs-search-trigger" id="docs-search-trigger" aria-haspopup="dialog" aria-controls="docs-search-dialog" aria-label="Search docs">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <span class="docs-search-trigger__label">Search docs…</span>
        <kbd class="docs-search-trigger__kbd">/</kbd>
      </button>
    </div>

    <div class="docs-backdrop" id="docs-backdrop" hidden></div>

    <div class="docs-shell${headings && headings.length >= 2 ? '' : ' docs-shell--no-toc'}">
      <aside class="docs-sidebar" id="docs-sidebar" aria-label="Documentation">
        <div class="docs-sidebar__head">
          <span>Documentation</span>
          <button type="button" class="docs-sidebar__close" id="docs-sidebar-close" aria-label="Close docs menu">Close</button>
        </div>
        <nav class="docs-nav" aria-label="Docs navigation">
${renderSidebarNav(page.slug)}
        </nav>
        <div class="docs-sidebar__foot">
          <a class="button button--small docs-sidebar__cta" href="${APP_ORIGIN}/">Open the editor</a>
          <a class="docs-sidebar__meta" href="/examples/">Browse examples</a>
        </div>
      </aside>

      <main id="main" tabindex="-1" class="docs-main">
        <article class="${isLanding ? 'docs-article docs-landing' : 'docs-article'}">
${contentHtml}
        </article>
        <footer class="docs-article__foot">
          <a href="${escapeHtml(editUrl)}" rel="noopener noreferrer">Edit this page on GitHub</a>
          ${markdownLink}
          <span>Source: <code>${escapeHtml(page.source)}</code></span>
        </footer>
${renderPager(page.slug)}
      </main>

${renderToc(headings)}
    </div>

${renderSearchDialog()}

    <footer>
      <p>Sruja means creation. Open source under MIT or Apache 2.0.</p>
      <nav aria-label="Footer">
        <a href="/whats-new/">What’s new</a>
        <a href="/examples/">Examples</a>
        <a href="https://github.com/sruja-ai/sruja">GitHub</a>
        <a href="/system-design-review-checklist/">Design review checklist</a>
        <a href="https://github.com/sruja-ai/sruja/issues">Report a problem</a>
        <a href="/privacy.html">Privacy</a>
        <a href="/terms.html">Terms</a>
      </nav>
    </footer>
  </body>
</html>
`
}
