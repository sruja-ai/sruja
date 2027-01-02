import type { PublicDiagram } from '../../src/io/publicDiagramFormat.ts'
import { PUBLIC_LIMITS, publicBytes } from '../../src/io/publicDiagramFormat.ts'
import { readPublicDiagram } from '../../src/io/publicDiagramRead.ts'
import { cardPacks } from './card/packs.ts'
import { publicDiagramSvg, stockCardSvg } from './card/svg.ts'
import {
  buildShowcaseDescription,
  escapeHtml,
  extractSvgSize,
  formatShortUtcDate,
  renderDiagramOutline,
} from './showcaseOutline.ts'
import {
  SHOWCASE_STORED_SVG_MAX_BYTES,
  SHOWCASE_SVG_VERSION,
  type ShowcasePageRecord,
} from './showcaseStore.ts'
import { SHOWCASE_PAGE_STYLES } from './showcaseStyles.ts'
import { cleanAuthorName, cleanShowcaseText } from './showcaseText.ts'

export { escapeHtml } from './showcaseOutline.ts'

/*
 * Renders the HTML document for a public diagram page. Contains zero scripts
 * and zero analytics trackers: navigation uses plain links, zoom uses CSS
 * radio controls, and the outline uses native <details>. All canonical, card,
 * and app URLs use the fixed sruja.ai and app.sruja.ai origins.
 */

export const PUBLIC_SITE_ORIGIN = 'https://sruja.ai'
export const PUBLIC_APP_ORIGIN = 'https://app.sruja.ai'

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
  preRenderedSvgVersion?: number | null,
): string {
  const safeRawTitle = cleanShowcaseText(page.title, PUBLIC_LIMITS.title) || 'Untitled diagram'
  const safeRawAuthor = cleanAuthorName(page.authorName)
  const pageUrl = `${PUBLIC_SITE_ORIGIN}/d/${page.id}`
  const cardUrl = `${PUBLIC_SITE_ORIGIN}/d/${page.id}/card.png`
  const copyUrl = `${PUBLIC_APP_ORIGIN}/?d=${page.id}`
  const reportUrl = `${PUBLIC_APP_ORIGIN}/report.html?id=${page.id}`
  const termsUrl = `${PUBLIC_SITE_ORIGIN}/terms#public-pages`

  const diagram = validatedDiagram(payloadText)
  const hasValidPayload = diagram !== null
  const title = escapeHtml(safeRawTitle)
  const author = escapeHtml(safeRawAuthor)
  const licence = escapeHtml(page.licence)
  const shortDate = escapeHtml(formatShortUtcDate(page.createdAt))
  const description = buildShowcaseDescription(safeRawTitle, safeRawAuthor, diagram)
  const escapedDescription = escapeHtml(description)
  const escapedAlt = escapeHtml(
    hasValidPayload
      ? `${safeRawTitle} architecture diagram`
      : `${safeRawTitle} preview card`,
  )

  // Reuse service-rendered SVG stored at publish time only when its renderer
  // version matches `SHOWCASE_SVG_VERSION`; otherwise re-render from the
  // authoritative validated JSON copy.
  const canReuseSvg =
    hasValidPayload &&
    typeof preRenderedSvg === 'string' &&
    preRenderedSvg !== '' &&
    (preRenderedSvgVersion === undefined || preRenderedSvgVersion === SHOWCASE_SVG_VERSION)

  const svg = canReuseSvg
    ? preRenderedSvg
    : hasValidPayload
      ? publicDiagramSvg(diagram, { author: safeRawAuthor, frame: false, clipPrefix: `p-${page.id}` })
      : stockCardSvg(safeRawTitle, safeRawAuthor, { filterText: false })

  const size = extractSvgSize(svg)
  const sizeStyle = size ? ` style="--svg-w: ${size.width}px; --svg-h: ${size.height}px;"` : ''

  const metaParts = ['Public architecture diagram']
  if (shortDate) metaParts.push(shortDate)
  if (author) metaParts.push(`Shared by ${author}`)
  metaParts.push(`Licence: <a href="${termsUrl}">${licence}</a>`)
  const byLine = metaParts.join(' · ')

  const primaryAction = hasValidPayload
    ? `<a class="btn btn-primary" href="${copyUrl}">Open a copy in Sruja</a>`
    : '<span class="copy-unavailable">A copy of this diagram is not currently available.</span>'

  const diagramBlock = hasValidPayload
    ? `<div class="diagram-viewer"${sizeStyle}>
        <div class="viewer-bar">
          <div class="zoom-toggle" role="radiogroup" aria-label="Diagram zoom">
            <input class="view-radio" type="radio" name="diagram-zoom" id="zoom-fit" checked />
            <label class="zoom-option" for="zoom-fit">Fit</label>
            <input class="view-radio" type="radio" name="diagram-zoom" id="zoom-actual" />
            <label class="zoom-option" for="zoom-actual">View actual size</label>
            <input class="view-radio" type="radio" name="diagram-zoom" id="zoom-large" />
            <label class="zoom-option" for="zoom-large">150%</label>
          </div>
          <span class="viewer-hint">Pinch or scroll at actual size to inspect labels.</span>
        </div>
        <div class="diagram-stage" role="region" aria-label="Diagram view" tabindex="0">
          <div class="diagram" role="img" aria-label="${escapedAlt}">${svg}</div>
        </div>
      </div>`
    : `<div class="diagram-stage"><div class="diagram" role="img" aria-label="${escapedAlt}">${svg}</div></div>`

  const outlineHtml = hasValidPayload ? renderDiagramOutline(diagram) : ''

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title} | Sruja</title>
    <meta name="description" content="${escapedDescription}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:site_name" content="Sruja" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${escapedDescription}" />
    <meta property="og:image" content="${cardUrl}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escapedAlt}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${escapedDescription}" />
    <meta name="twitter:image" content="${cardUrl}" />
    <meta name="twitter:image:alt" content="${escapedAlt}" />
    <style>${SHOWCASE_PAGE_STYLES}</style>
  </head>
  <body>
    <main class="shell">
      <header class="top">
        <div class="top-main">
          <h1>${title}</h1>
          <p class="meta">${byLine}</p>
          <p class="lead">Open an editable copy to trace dependencies and check for risks. No sign-in. The original stays unchanged.</p>
        </div>
        <div class="top-side">
          ${primaryAction}
          <a class="brand" href="${PUBLIC_SITE_ORIGIN}/">Sruja</a>
        </div>
      </header>
      ${diagramBlock}
      ${outlineHtml}
      <div class="address-row">
        <label for="page-address">Page address:</label>
        <input id="page-address" class="page-url" type="text" readonly value="${pageUrl}" aria-label="Page address" />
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

export function renderShowcaseErrorPage(title: string, message: string, options?: { retryUrl?: string }): string {
  const safeTitle = escapeHtml(title)
  const safeMessage = escapeHtml(message)
  const retryButton = options?.retryUrl
    ? `<a class="btn btn-primary" href="${escapeHtml(options.retryUrl)}">Retry</a>`
    : ''
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle} | Sruja</title>
    <style>${SHOWCASE_PAGE_STYLES}</style>
  </head>
  <body>
    <main class="notice">
      <h1>${safeTitle}</h1>
      <p class="meta">${safeMessage}</p>
      <div class="notice-actions">${retryButton}<a class="btn" href="${PUBLIC_SITE_ORIGIN}/">Back to Sruja</a></div>
    </main>
  </body>
</html>`
}
