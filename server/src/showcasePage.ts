import type { PublicDiagram } from '../../src/io/publicDiagramFormat.ts'
import { PUBLIC_LIMITS, publicBytes } from '../../src/io/publicDiagramFormat.ts'
import { readPublicDiagram } from '../../src/io/publicDiagramRead.ts'
import { cardPacks } from './card/packs.ts'
import { publicDiagramSvg, stockCardSvg } from './card/svg.ts'
import { SHOWCASE_STORED_SVG_MAX_BYTES, type ShowcasePageRecord } from './showcaseStore.ts'
import { cleanAuthorName, cleanShowcaseText } from './showcaseText.ts'

/*
 * Renders the HTML document for a public diagram page. Contains no script of
 * its own: every action is a plain link and the page address is selectable.
 * All canonical, card, and sharing URLs are built from the fixed sruja.ai and
 * app.sruja.ai origins, never from request headers.
 */

export const PUBLIC_SITE_ORIGIN = 'https://sruja.ai'
export const PUBLIC_APP_ORIGIN = 'https://app.sruja.ai'

const UMAMI_SCRIPT =
  '<script defer src="https://cloud.umami.is/script.js" data-website-id="21412c6d-e3a3-4c99-b254-11083611381c" data-domains="sruja.ai,www.sruja.ai,app.sruja.ai" data-exclude-search="true" data-exclude-hash="true"></script>'

const PAGE_STYLES = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  background: #fafbfd;
  color: #15181e;
  line-height: 1.5;
}
.shell {
  max-width: 1184px;
  margin: 0 auto;
  padding: 20px 16px 40px;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 16px;
}
.brand {
  font-weight: 600;
  font-size: 14px;
  color: #3b4250;
  text-decoration: none;
}
.brand:hover { text-decoration: underline; }
h1 {
  margin: 0;
  font-size: 24px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.meta {
  margin: 4px 0 0;
  font-size: 14px;
  color: #667085;
  overflow-wrap: anywhere;
}
.diagram {
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  background: #ffffff;
  border: 1px solid #e6e9ef;
  border-radius: 14px;
  padding: 16px;
}
.diagram svg {
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
  max-height: 75vh;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
}
.btn {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 6px 14px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;
  border: 1px solid #d2d7e0;
  background: #ffffff;
  color: #15181e;
}
.btn-primary {
  background: #4f6bed;
  border-color: #4f6bed;
  color: #ffffff;
}
.btn:hover { opacity: 0.92; }
.btn:focus-visible, .page-url:focus-visible, a:focus-visible {
  outline: 2px solid #4f6bed;
  outline-offset: 2px;
}
.address-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
  font-size: 13px;
  color: #667085;
}
.page-url {
  display: inline-block;
  padding: 4px 10px;
  background: #f7f8fa;
  border: 1px solid #e6e9ef;
  border-radius: 6px;
  color: #15181e;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  user-select: all;
  overflow-wrap: anywhere;
}
footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  margin-top: 24px;
  padding-top: 14px;
  border-top: 1px solid #e6e9ef;
  font-size: 13px;
  color: #667085;
}
footer a { color: #3b4250; }
.notice {
  max-width: 560px;
  margin: 64px auto;
  padding: 24px;
  background: #ffffff;
  border: 1px solid #e6e9ef;
  border-radius: 14px;
}
`.trim()

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function validatedDiagram(payloadText: string | null): PublicDiagram | null {
  if (payloadText === null) return null
  try {
    const parsed: unknown = JSON.parse(payloadText)
    const checked = readPublicDiagram(parsed, cardPacks)
    return checked.ok ? checked.diagram : null
  } catch {
    return null
  }
}

export function renderShowcasePage(
  page: ShowcasePageRecord,
  payloadText: string | null,
  preRenderedSvg?: string | null,
): string {
  const safeRawTitle = cleanShowcaseText(page.title, PUBLIC_LIMITS.title) || 'Untitled diagram'
  const safeRawAuthor = cleanAuthorName(page.authorName)
  const pageUrl = `${PUBLIC_SITE_ORIGIN}/${page.id}`
  const cardUrl = `${PUBLIC_SITE_ORIGIN}/${page.id}/card.png`
  const copyUrl = `${PUBLIC_APP_ORIGIN}/?p=${page.id}`
  const reportUrl = `${PUBLIC_APP_ORIGIN}/report.html?id=${page.id}`
  const termsUrl = `${PUBLIC_SITE_ORIGIN}/terms#public-pages`
  const shareXUrl = `https://x.com/intent/post?url=${encodeURIComponent(pageUrl)}&text=${encodeURIComponent(safeRawTitle)}`
  const shareLinkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageUrl)}`

  const title = escapeHtml(safeRawTitle)
  const author = escapeHtml(safeRawAuthor)
  const licence = escapeHtml(page.licence)
  const description = safeRawAuthor
    ? `${safeRawTitle} — architecture diagram shared by ${safeRawAuthor} on Sruja.`
    : `${safeRawTitle} — architecture diagram shared on Sruja.`
  const escapedDescription = escapeHtml(description)
  const escapedAlt = escapeHtml(`${safeRawTitle} architecture diagram`)

  // Reuse service-rendered SVG stored at publish time when available and matching
  // the payload digest; otherwise re-validate the stored copy before rendering.
  // Pages that were given the stock card always show the stock drawing.
  let svg: string
  if (page.stockCard === true) {
    svg = stockCardSvg(safeRawTitle, safeRawAuthor)
  } else if (typeof preRenderedSvg === 'string' && preRenderedSvg !== '') {
    svg = preRenderedSvg
  } else {
    const diagram = validatedDiagram(payloadText)
    svg =
      diagram !== null
        ? publicDiagramSvg(diagram, { author: safeRawAuthor, frame: false, clipPrefix: `p-${page.id}` })
        : stockCardSvg(safeRawTitle, safeRawAuthor)
  }

  const byLine = author
    ? `By ${author} · Licence: ${licence}`
    : `Licence: ${licence}`

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title} | Sruja</title>
    <meta name="description" content="${escapedDescription}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${escapedDescription}" />
    <meta property="og:image" content="${cardUrl}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escapedAlt}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${escapedDescription}" />
    <meta name="twitter:image" content="${cardUrl}" />
    <style>${PAGE_STYLES}</style>
    ${UMAMI_SCRIPT}
  </head>
  <body>
    <main class="shell">
      <div class="top">
        <div>
          <h1>${title}</h1>
          <p class="meta">${byLine}</p>
        </div>
        <a class="brand" href="${PUBLIC_SITE_ORIGIN}/">Sruja</a>
      </div>
      <div class="diagram" role="img" aria-label="${escapedAlt}">${svg}</div>
      <nav class="actions" aria-label="Diagram actions">
        <a class="btn btn-primary" href="${copyUrl}">Open a copy in Sruja</a>
        <a class="btn" href="${escapeHtml(shareXUrl)}" rel="noopener noreferrer">Post on X</a>
        <a class="btn" href="${escapeHtml(shareLinkedInUrl)}" rel="noopener noreferrer">Post on LinkedIn</a>
      </nav>
      <div class="address-row">
        <span>Page address:</span>
        <code class="page-url" tabindex="0">${pageUrl}</code>
      </div>
      <footer>
        <a href="${reportUrl}" rel="noopener noreferrer">Report this page</a>
        <a href="${termsUrl}">Terms</a>
      </footer>
    </main>
  </body>
</html>`
}

export function renderShowcaseInlineSvg(diagram: PublicDiagram, authorName: string, id: string): string | null {
  try {
    const svg = publicDiagramSvg(diagram, { author: cleanAuthorName(authorName), frame: false, clipPrefix: `p-${id}` })
    return publicBytes(svg) <= SHOWCASE_STORED_SVG_MAX_BYTES ? svg : null
  } catch {
    return null
  }
}

export function renderShowcaseErrorPage(title: string, message: string): string {
  const safeTitle = escapeHtml(title)
  const safeMessage = escapeHtml(message)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle} | Sruja</title>
    <style>${PAGE_STYLES}</style>
  </head>
  <body>
    <main class="notice">
      <h1>${safeTitle}</h1>
      <p class="meta">${safeMessage}</p>
      <p><a class="btn" href="${PUBLIC_SITE_ORIGIN}/">Back to Sruja</a></p>
    </main>
  </body>
</html>`
}
