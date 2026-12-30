/*
 * Renders the beginner-friendly Architecture Gallery (/examples/) and individual
 * interactive lesson pages (/examples/<slug>/) as complete static HTML strings.
 *
 * Exports:
 *   renderGallery(lessons)
 *   renderLesson(lesson, lessons)
 *
 * No third-party dependencies and no inline JavaScript.
 */

import { readFileSync } from 'node:fs'

export const systems = JSON.parse(readFileSync(new URL('../site/examples/systems.json', import.meta.url), 'utf8'))

const SITE_ORIGIN = 'https://sruja.ai'
const APP_ORIGIN = 'https://app.sruja.ai'
const GALLERY_PATH = '/examples/'

export const CATEGORIES = ['AI', 'Infrastructure', 'Everyday systems']

const NODE_TYPES = {
  user: {
    label: 'User',
    accent: '#2E9E5B',
    ink: '#1B6539',
    soft: '#EAF6EF',
    border: '#9CD5B3',
  },
  client: {
    label: 'Client',
    accent: '#7A8B2D',
    ink: '#4B5617',
    soft: '#F3F5E6',
    border: '#C7D197',
  },
  service: {
    label: 'Service',
    accent: '#4F6BED',
    ink: '#2940B0',
    soft: '#EDF0FD',
    border: '#A7B6F7',
  },
  queue: {
    label: 'Queue',
    accent: '#7A5AF8',
    ink: '#4C2DC4',
    soft: '#F1EDFE',
    border: '#BEB0FB',
  },
  database: {
    label: 'Database',
    accent: '#0E9F8A',
    ink: '#086658',
    soft: '#E6F6F3',
    border: '#8FD6CA',
  },
  externalSystem: {
    label: 'External',
    accent: '#D2557B',
    ink: '#932649',
    soft: '#FBEFF3',
    border: '#E9AABF',
  },
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ID_RE = /^[a-z0-9][a-z0-9_-]*$/

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function assertText(value, field, slug) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Lesson "${slug}": field "${field}" must be a non-empty plain string.`)
  }
  return value.trim()
}

function validateLesson(lesson, index) {
  if (!lesson || typeof lesson !== 'object') {
    throw new Error(`Lesson at index ${index} must be an object.`)
  }
  const slug = String(lesson.slug ?? '')
  if (!SLUG_RE.test(slug)) {
    throw new Error(`Lesson at index ${index}: invalid slug "${slug}".`)
  }
  const title = assertText(lesson.title, 'title', slug)
  const pageTitle = assertText(lesson.pageTitle ?? title, 'pageTitle', slug)
  const category = assertText(lesson.category, 'category', slug)
  if (!CATEGORIES.includes(category)) {
    throw new Error(`Lesson "${slug}": unknown category "${category}". Expected one of: ${CATEGORIES.join(', ')}.`)
  }
  const question = assertText(lesson.question, 'question', slug)
  const summary = assertText(lesson.summary, 'summary', slug)
  const concept = assertText(lesson.concept, 'concept', slug)
  const challenge = assertText(lesson.challenge, 'challenge', slug)
  const answer = assertText(lesson.answer, 'answer', slug)

  if (!Array.isArray(lesson.nodes) || lesson.nodes.length < 4 || lesson.nodes.length > 6) {
    throw new Error(`Lesson "${slug}": "nodes" must be an array of 4 to 6 items.`)
  }
  const seenIds = new Set()
  const seenCells = new Set()
  const nodes = lesson.nodes.map((node, ni) => {
    if (!node || typeof node !== 'object') {
      throw new Error(`Lesson "${slug}": node[${ni}] must be an object.`)
    }
    const id = String(node.id ?? '')
    if (!ID_RE.test(id)) {
      throw new Error(`Lesson "${slug}": node[${ni}] has invalid id "${id}".`)
    }
    if (seenIds.has(id)) {
      throw new Error(`Lesson "${slug}": duplicate node id "${id}".`)
    }
    seenIds.add(id)
    const name = assertText(node.name, `nodes[${ni}].name`, slug)
    const type = String(node.type ?? '')
    if (!Object.hasOwn(NODE_TYPES, type)) {
      throw new Error(`Lesson "${slug}": node "${id}" has invalid type "${type}".`)
    }
    const note = assertText(node.note, `nodes[${ni}].note`, slug)
    const col = node.col
    const row = node.row
    if (!Number.isInteger(col) || col < 0 || col > 2 || !Number.isInteger(row) || row < 0 || row > 1) {
      throw new Error(`Lesson "${slug}": node "${id}" has invalid grid position (${col}, ${row}). Expected col 0..2, row 0..1.`)
    }
    const cellKey = `${col},${row}`
    if (seenCells.has(cellKey)) {
      throw new Error(`Lesson "${slug}": multiple nodes occupy cell (${col}, ${row}).`)
    }
    seenCells.add(cellKey)
    return { id, name, type, note, col, row }
  })

  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  if (!Array.isArray(lesson.steps) || lesson.steps.length < 4 || lesson.steps.length > 6) {
    throw new Error(`Lesson "${slug}": "steps" must be an array of 4 to 6 items.`)
  }
  const steps = lesson.steps.map((step, si) => {
    if (!step || typeof step !== 'object') {
      throw new Error(`Lesson "${slug}": step[${si}] must be an object.`)
    }
    const from = String(step.from ?? '')
    const to = String(step.to ?? '')
    const fromNode = nodeById.get(from)
    const toNode = nodeById.get(to)
    if (!fromNode || !toNode) {
      throw new Error(`Lesson "${slug}": step[${si}] references unknown node "${from}" -> "${to}".`)
    }
    if (from === to) {
      throw new Error(`Lesson "${slug}": step[${si}] must connect two different nodes.`)
    }
    const dc = Math.abs(fromNode.col - toNode.col)
    const dr = Math.abs(fromNode.row - toNode.row)
    if (dc > 1 || dr > 1) {
      throw new Error(`Lesson "${slug}": step[${si}] (${from} -> ${to}) must connect adjacent cells.`)
    }
    const label = assertText(step.label, `steps[${si}].label`, slug)
    const caption = assertText(step.caption, `steps[${si}].caption`, slug)
    return { from, to, label, caption, fromNode, toNode }
  })

  return { slug, title, pageTitle, category, question, summary, concept, challenge, answer, nodes, steps }
}

function validateLessons(lessons) {
  if (!Array.isArray(lessons)) {
    throw new Error('Expected "lessons" to be an array.')
  }
  const seenSlugs = new Set()
  return lessons.map((lesson, i) => {
    const valid = validateLesson(lesson, i)
    if (seenSlugs.has(valid.slug)) {
      throw new Error(`Duplicate lesson slug "${valid.slug}".`)
    }
    seenSlugs.add(valid.slug)
    return valid
  })
}

const reading = {
  'ride-matching': ['How Uber matches riders and drivers', 'https://www.uber.com/us/en/marketplace/matching/'],
  kafka: ['Introduction to Apache Kafka', 'https://kafka.apache.org/intro/'],
  'coding-assistant': ['Introducing Codex', 'https://openai.com/index/introducing-codex/'],
  'multi-cloud': ['Hybrid and multi-cloud patterns', 'https://docs.cloud.google.com/architecture/hybrid-multicloud-patterns'],
  'hybrid-cloud': ['Hybrid and multi-cloud patterns', 'https://docs.cloud.google.com/architecture/hybrid-multicloud-patterns'],
}

function illustrativeNote({ slug }) {
  if (slug === 'ride-matching') return 'This example uses a simple dispatch rule. Uber’s own matching process is more complex.'
  if (slug === 'coding-assistant') return 'This example illustrates a coding workflow. OpenAI’s internal architecture may differ.'
  return null
}

function categorySlug(category) {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function wrapLines(text, maxChars) {
  if (text.length <= maxChars) return [text]
  const words = text.split(/\s+/)
  const lines = []
  let current = ''
  for (const word of words) {
    if (!current) {
      current = word
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  if (lines.length <= 2) return lines
  return [lines[0], lines.slice(1).join(' ')]
}

function iconPaths(type) {
  switch (type) {
    case 'user':
      return '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.4 3.6-5.5 7-5.5s6.2 2.1 7 5.5"/>'
    case 'client':
      return '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M3.5 9.5h17M7 7.25h.01M10 7.25h.01"/>'
    case 'service':
      return '<path d="M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z"/><path d="M4.5 7.7L12 12l7.5-4.3M12 12v8.5"/>'
    case 'queue':
      return '<rect x="4" y="5" width="16" height="3.8" rx="1.4"/><rect x="4" y="10.1" width="16" height="3.8" rx="1.4"/><rect x="4" y="15.2" width="16" height="3.8" rx="1.4"/>'
    case 'database':
      return '<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.5v11c0 1.7 3.1 3 7 3s7-1.3 7-3v-11M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>'
    case 'externalSystem':
    default:
      return '<circle cx="12" cy="12" r="8.2"/><ellipse cx="12" cy="12" rx="3.4" ry="8.2"/><path d="M4 12h16"/>'
  }
}

function controlIcon(name) {
  switch (name) {
    case 'arrow-right':
      return '<svg class="ex-inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
    case 'external':
      return '<svg class="ex-inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M10 7H6.5A1.5 1.5 0 0 0 5 8.5v9A1.5 1.5 0 0 0 6.5 19h9a1.5 1.5 0 0 0 1.5-1.5V14"/></svg>'
    case 'info':
      return '<svg class="ex-inline-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.5h.01"/></svg>'
    default:
      return ''
  }
}

function renderIconBadge(type, x, y, size, iconScale) {
  const meta = NODE_TYPES[type] ?? NODE_TYPES.service
  const offset = (size - 24 * iconScale) / 2
  const r = Math.round(size * 0.28)
  return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">`
    + `<rect width="${size}" height="${size}" rx="${r}" fill="${meta.soft}" stroke="${meta.border}" stroke-width="1.2"/>`
    + `<g transform="translate(${offset.toFixed(1)}, ${offset.toFixed(1)}) scale(${iconScale.toFixed(3)})" fill="none" stroke="${meta.ink}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${iconPaths(type)}</g>`
    + `</g>`
}

function boxBorderPoint(cx, cy, hw, hh, dx, dy, pad) {
  const tx = Math.abs(dx) > 1e-6 ? (hw + pad) / Math.abs(dx) : Infinity
  const ty = Math.abs(dy) > 1e-6 ? (hh + pad) / Math.abs(dy) : Infinity
  const t = Math.min(tx, ty)
  return { x: cx + dx * t, y: cy + dy * t }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function computeEdgeGeometry(lesson, layout) {
  const { nodePos, boxW, boxH, curveUnit, endPad, arrowPad } = layout
  const hw = boxW / 2
  const hh = boxH / 2

  // Group steps sharing an unordered pair so parallel/bidirectional edges separate cleanly.
  const pairGroups = new Map()
  lesson.steps.forEach((step, idx) => {
    const key = [step.from, step.to].sort().join('|')
    if (!pairGroups.has(key)) pairGroups.set(key, [])
    pairGroups.get(key).push(idx)
  })

  // Detect crossing diagonals in the same 2x2 quad so their labels do not overlap at the center.
  const diagInfo = new Map()
  const quadBuckets = new Map()
  lesson.steps.forEach((step, idx) => {
    const a = step.fromNode
    const b = step.toNode
    if (Math.abs(a.col - b.col) === 1 && Math.abs(a.row - b.row) === 1) {
      const quadCol = Math.min(a.col, b.col)
      const slope = (b.row - a.row) / (b.col - a.col) // +1 or -1
      const key = `${quadCol}`
      if (!quadBuckets.has(key)) quadBuckets.set(key, { pos: [], neg: [] })
      quadBuckets.get(key)[slope > 0 ? 'pos' : 'neg'].push(idx)
    }
  })
  for (const bucket of quadBuckets.values()) {
    if (bucket.pos.length > 0 && bucket.neg.length > 0) {
      // Stagger labels symmetrically away from the center X crossing.
      for (const idx of bucket.pos) diagInfo.set(idx, 0.27)
      for (const idx of bucket.neg) diagInfo.set(idx, 0.73)
    }
  }

  return lesson.steps.map((step, idx) => {
    const fromP = nodePos.get(step.from)
    const toP = nodePos.get(step.to)
    const key = [step.from, step.to].sort().join('|')
    const group = pairGroups.get(key)
    const posInGroup = group.indexOf(idx)
    const count = group.length

    // Canonical normal from sorted pair ensures reverse edges bow to opposite sides.
    const [firstId, secondId] = key.split('|')
    const c1 = nodePos.get(firstId)
    const c2 = nodePos.get(secondId)
    const cdx = c2.x - c1.x
    const cdy = c2.y - c1.y
    const clen = Math.hypot(cdx, cdy) || 1
    const cnx = -cdy / clen
    const cny = cdx / clen

    let curve = 0
    if (count > 1) {
      const slot = posInGroup - (count - 1) / 2
      curve = slot * curveUnit * 2
    }

    const dx = toP.x - fromP.x
    const dy = toP.y - fromP.y
    const shiftFactor = count > 1 ? curve * 0.42 : 0
    const sShiftX = cnx * shiftFactor
    const sShiftY = cny * shiftFactor
    const eShiftX = cnx * shiftFactor
    const eShiftY = cny * shiftFactor

    const scx = clamp(fromP.x + sShiftX, fromP.x - hw * 0.55, fromP.x + hw * 0.55)
    const scy = clamp(fromP.y + sShiftY, fromP.y - hh * 0.55, fromP.y + hh * 0.55)
    const ecx = clamp(toP.x + eShiftX, toP.x - hw * 0.55, toP.x + hw * 0.55)
    const ecy = clamp(toP.y + eShiftY, toP.y - hh * 0.55, toP.y + hh * 0.55)

    // Intersect along shifted vector from original center offsets properly clamped to box edges.
    const startPt = boxBorderPoint(scx, scy, hw - Math.abs(scx - fromP.x), hh - Math.abs(scy - fromP.y), dx, dy, endPad)
    const endPt = boxBorderPoint(ecx, ecy, hw - Math.abs(ecx - toP.x), hh - Math.abs(ecy - toP.y), -dx, -dy, arrowPad)

    const midX = (startPt.x + endPt.x) / 2
    const midY = (startPt.y + endPt.y) / 2
    const qx = midX + cnx * curve
    const qy = midY + cny * curve

    const d = Math.abs(curve) > 0.5
      ? `M ${startPt.x.toFixed(1)} ${startPt.y.toFixed(1)} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${endPt.x.toFixed(1)} ${endPt.y.toFixed(1)}`
      : `M ${startPt.x.toFixed(1)} ${startPt.y.toFixed(1)} L ${endPt.x.toFixed(1)} ${endPt.y.toFixed(1)}`

    const t = diagInfo.get(idx) ?? 0.5
    const inv = 1 - t
    const labelX = Math.abs(curve) > 0.5
      ? inv * inv * startPt.x + 2 * inv * t * qx + t * t * endPt.x
      : startPt.x + (endPt.x - startPt.x) * t
    const labelY = Math.abs(curve) > 0.5
      ? inv * inv * startPt.y + 2 * inv * t * qy + t * t * endPt.y
      : startPt.y + (endPt.y - startPt.y) * t

    return {
      idx,
      step,
      d,
      startPt,
      endPt,
      labelX,
      labelY,
      hasCurve: Math.abs(curve) > 0.5,
      isDiagonalCrossing: diagInfo.has(idx),
      useNumber: count > 1 && fromP.col === toP.col,
    }
  })
}

function buildPreviewLayout(lesson) {
  const width = 440
  const height = 204
  const boxW = 116
  const boxH = 58
  const colX = [68, 220, 372]
  const rowY = [52, 152]
  const nodePos = new Map()
  for (const node of lesson.nodes) {
    nodePos.set(node.id, { x: colX[node.col], y: rowY[node.row], col: node.col, row: node.row })
  }
  return { width, height, boxW, boxH, nodePos, curveUnit: 13, endPad: 2, arrowPad: 5 }
}

function renderPreviewSvg(lesson) {
  const layout = buildPreviewLayout(lesson)
  const edges = computeEdgeGeometry(lesson, layout)
  const prefix = `pv-${lesson.slug}`

  const edgesMarkup = edges.map((edge) =>
    `<path d="${edge.d}" fill="none" stroke="#8589b3" stroke-width="1.7" stroke-linecap="round" marker-end="url(#${prefix}-arrow)"/>`
  ).join('')

  const dotsMarkup = edges.map((edge) =>
    `<g transform="translate(${edge.labelX.toFixed(1)}, ${edge.labelY.toFixed(1)})">`
      + `<circle r="8.5" fill="#ffffff" stroke="#8589b3" stroke-width="1.2"/>`
      + `<text y="0.5" text-anchor="middle" dominant-baseline="central" font-size="9" font-weight="700" fill="#2e3156">${edge.idx + 1}</text>`
      + `</g>`
  ).join('')

  const nodesMarkup = lesson.nodes.map((node) => {
    const pos = layout.nodePos.get(node.id)
    const meta = NODE_TYPES[node.type] ?? NODE_TYPES.service
    const x = pos.x - layout.boxW / 2
    const y = pos.y - layout.boxH / 2
    const lines = wrapLines(node.name, 14)
    const labelY = lines.length > 1 ? y + 36 : y + 42
    const textSvg = lines.map((line, li) =>
      `<text x="${pos.x.toFixed(1)}" y="${(labelY + li * 11).toFixed(1)}" text-anchor="middle" font-family="var(--display)" font-size="10.2" font-weight="700" fill="#14142b">${escapeHtml(line)}</text>`
    ).join('')
    return `<g>`
      + `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${layout.boxW}" height="${layout.boxH}" rx="10" fill="#ffffff" stroke="${meta.border}" stroke-width="1.4"/>`
      + renderIconBadge(node.type, pos.x - 10, y + 6, 20, 0.54)
      + textSvg
      + `</g>`
  }).join('')

  return `<svg class="ex-preview-svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" aria-hidden="true">`
    + `<defs><marker id="${prefix}-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 1 1 L 9 5 L 1 9 z" fill="#8589b3"/></marker></defs>`
    + `<g>${edgesMarkup}</g>`
    + `<g>${nodesMarkup}</g>`
    + `<g>${dotsMarkup}</g>`
    + `</svg>`
}

function structuredData(title, description, url, article) {
  const crumbs = [['Sruja', SITE_ORIGIN + '/']]
  const gallery = SITE_ORIGIN + GALLERY_PATH
  if (url.startsWith(gallery) && url !== gallery) crumbs.push(['Architecture examples', gallery])
  const headline = title.replace(/ \| Sruja$/, '')
  crumbs.push([headline, url])
  const graph = [{
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, item], index) => ({ '@type': 'ListItem', position: index + 1, name, item })),
  }]
  if (article) graph.push({ '@type': 'Article', headline, description, url, author: { '@type': 'Organization', name: 'Sruja', url: SITE_ORIGIN + '/' } })
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')
}

function renderDocument({ title, description, canonicalUrl, ogType, body, resource = false }) {
  const safeTitle = escapeHtml(title)
  const safeDesc = escapeHtml(description)
  const safeCanonical = escapeHtml(canonicalUrl)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    <script type="application/ld+json">${structuredData(title, description, canonicalUrl, ogType === 'article')}</script>
    <meta name="description" content="${safeDesc}" />
    <link rel="canonical" href="${safeCanonical}" />
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta name="theme-color" content="#4F46E5" />
    <meta property="og:type" content="${escapeHtml(ogType)}" />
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
    ${resource ? '<link rel="stylesheet" href="/resources.css" />' : `<link rel="stylesheet" href="/examples/gallery.css" />
    <script src="/examples/gallery.js" defer></script>
    <link rel="stylesheet" href="/examples/systems.css" />
    <script src="/examples/systems.js" defer></script>`}
  </head>
  <body>
${body}
  </body>
</html>
`
}

function renderHeader(activeSection) {
  const examplesCurrent = activeSection === 'gallery' ? ' aria-current="page"' : ''
  return `    <a class="skip" href="#main">Skip to content</a>
    <header class="bar ex-bar">
      <a class="bar__logo" href="/"><img src="/images/sruja-logo.svg" alt="Sruja" width="106" height="40" /></a>
      <nav aria-label="Main">
        <a class="bar__link" href="/features/"${activeSection === 'features' ? ' aria-current="page"' : ''}>Features</a>
        <a class="bar__link" href="${GALLERY_PATH}"${examplesCurrent}>Examples</a>
        <a class="bar__link" href="/system-design-review-checklist/">Checklist</a>
        <a class="bar__link" href="/docs/"${activeSection === 'docs' ? ' aria-current="page"' : ''}>Docs</a>
        <a class="button button--small" href="${APP_ORIGIN}/">Open Sruja</a>
      </nav>
    </header>`
}

function renderFooter() {
  return `    <footer>
      <p>Sruja means creation. Open source under MIT or Apache 2.0.</p>
      <nav aria-label="Footer">
        <a href="/whats-new/">What’s new</a>
        <a href="${GALLERY_PATH}">Examples</a>
        <a href="https://github.com/sruja-ai/sruja">GitHub</a>
        <a href="/system-design-review-checklist/">Design review checklist</a>
        <a href="https://github.com/sruja-ai/sruja/issues">Report a problem</a>
        <a href="/privacy.html">Privacy</a>
        <a href="/terms.html">Terms</a>
      </nav>
    </footer>`
}

function renderLessonCard(lesson) {
  const url = `${GALLERY_PATH}${lesson.slug}/`
  const note = illustrativeNote(lesson)
  const catClass = `ex-cat-pill ex-cat-pill--${categorySlug(lesson.category)}`
  const noteBadge = note
    ? `<span class="ex-illustrative-tag">Illustrative model</span>`
    : ''
  const partsLabel = `${lesson.nodes.length} parts`
  const stepsLabel = `${lesson.steps.length} steps`

  return `          <article class="ex-card" data-category="${escapeHtml(lesson.category)}">
            <a class="ex-card__preview" href="${escapeHtml(url)}" tabindex="-1" aria-hidden="true">
              ${renderPreviewSvg(lesson)}
            </a>
            <div class="ex-card__body">
              <div class="ex-card__tags">
                <span class="${escapeHtml(catClass)}">${escapeHtml(lesson.category)}</span>
                ${noteBadge}
              </div>
              <h2 class="ex-card__title"><a href="${escapeHtml(url)}">${escapeHtml(lesson.title)}</a></h2>
              <p class="ex-card__question">${escapeHtml(lesson.question)}</p>
              <p class="ex-card__summary">${escapeHtml(lesson.summary)}</p>
              <div class="ex-card__meta">
                <span class="ex-card__counts">${escapeHtml(partsLabel)} · ${escapeHtml(stepsLabel)}</span>
                <span class="ex-card__cta" aria-hidden="true">Step through ${controlIcon('arrow-right')}</span>
              </div>
            </div>
          </article>`
}

/**
 * Renders the /examples/ Architecture Gallery page as a complete static HTML string.
 * @param {Array<object>} rawLessons
 * @returns {string}
 */
export function renderGallery(rawLessons) {
  const lessons = validateLessons(rawLessons)
  const counts = new Map(CATEGORIES.map((cat) => [cat, 0]))
  for (const lesson of lessons) {
    counts.set(lesson.category, (counts.get(lesson.category) ?? 0) + 1)
  }

  const filterButtons = [
    `<button class="ex-filter-btn" type="button" data-filter="All" aria-pressed="true">All <span class="ex-filter-count">${lessons.length}</span></button>`,
    ...CATEGORIES.map((cat) => {
      const count = counts.get(cat) ?? 0
      return `<button class="ex-filter-btn" type="button" data-filter="${escapeHtml(cat)}" aria-pressed="false">${escapeHtml(cat)} <span class="ex-filter-count">${count}</span></button>`
    }),
  ].join('\n          ')

  const cardsMarkup = lessons.length > 0
    ? lessons.map(renderLessonCard).join('\n')
    : `          <p class="ex-empty">No examples are published yet. Check back soon or open Sruja to draw your own system.</p>`

  const title = 'Animated software architecture examples | Sruja'
  const description = 'Step through beginner-friendly visual diagrams of AI workflows, infrastructure patterns, and everyday systems, then open any example in Sruja to edit and present.'

  const body = `${renderHeader('gallery')}

    <main id="main" tabindex="-1">
      ${featuredSystems()}
      <section class="ex-catalog" aria-labelledby="catalog-title">
        <h2 id="catalog-title">Beginner walkthroughs</h2>
        <div class="ex-toolbar">
          <div class="ex-filter-bar" role="group" aria-label="Filter examples by category" hidden>
          ${filterButtons}
          </div>
          <p class="ex-filter-status" role="status" aria-live="polite" hidden></p>
        </div>

        <div class="ex-grid" id="gallery-grid">
${cardsMarkup}
        </div>
        <p class="ex-empty" id="gallery-empty" hidden>No examples match that category right now.</p>
      </section>

      <section class="ex-catalog" aria-labelledby="retry-title">
        <h2 id="retry-title">When services retry</h2>
        <p>What happens when a payment succeeds but its reply gets lost? <a href="/examples/checkout-retries/">Follow one order through three services</a>.</p>
      </section>

      <section class="start">
        <div>
          <h2>Ready to map your own system?</h2>
          <p>Start with two boxes and one arrow. Your diagram stays in your browser until you share it or save it elsewhere.</p>
        </div>
        <a class="button button--light" href="${APP_ORIGIN}/">Open Sruja</a>
      </section>
    </main>

${renderFooter()}`

  return renderDocument({
    title,
    description,
    canonicalUrl: `${SITE_ORIGIN}${GALLERY_PATH}`,
    ogType: 'website',
    body,
  })
}

function renderPartCard(node) {
  const meta = NODE_TYPES[node.type] ?? NODE_TYPES.service
  return `            <li class="ex-part" data-part-id="${escapeHtml(node.id)}">
              <div class="ex-part__head">
                <span class="ex-part__icon" style="--part-soft:${meta.soft};--part-border:${meta.border};--part-ink:${meta.ink}" aria-hidden="true">
                  <svg viewBox="0 0 24 24">${iconPaths(node.type)}</svg>
                </span>
                <div class="ex-part__titles">
                  <h3>${escapeHtml(node.name)}</h3>
                  <span class="ex-part__type" style="color:${meta.ink}">${escapeHtml(meta.label)}</span>
                </div>
              </div>
              <p>${escapeHtml(node.note)}</p>
            </li>`
}

function renderStepRow(step, idx) {
  return `            <li class="ex-step" data-step-row="${idx}">
              <div class="ex-step__trigger">
                <span class="ex-step__num" aria-hidden="true">${idx + 1}</span>
                <span class="ex-step__content">
                  <span class="ex-step__route">
                    <strong>${escapeHtml(step.fromNode.name)}</strong>
                    <span class="ex-step__arrow" aria-hidden="true">\u2192</span>
                    <strong>${escapeHtml(step.toNode.name)}</strong>
                    <span class="ex-step__verb">${escapeHtml(step.label)}</span>
                  </span>
                  <span class="ex-step__caption">${escapeHtml(step.caption)}</span>
                </span>
              </div>
            </li>`
}

/**
 * Renders a single lesson page (/examples/<slug>/) as a complete static HTML string.
 * @param {object} rawLesson
 * @param {Array<object>} [rawLessons]
 * @returns {string}
 */
export function renderLesson(rawLesson, rawLessons = []) {
  const lesson = validateLesson(rawLesson, 0)
  const allLessons = Array.isArray(rawLessons) && rawLessons.length > 0
    ? validateLessons(rawLessons)
    : [lesson]

  const currentIdx = allLessons.findIndex((item) => item.slug === lesson.slug)
  const prevLesson = currentIdx > 0 ? allLessons[currentIdx - 1] : null
  const nextLesson = currentIdx >= 0 && currentIdx < allLessons.length - 1 ? allLessons[currentIdx + 1] : null

  const editUrl = `${APP_ORIGIN}/?example=learn-${lesson.slug}`
  const presentUrl = `${APP_ORIGIN}/?example=learn-${lesson.slug}&present=1`
  const note = illustrativeNote(lesson)
  const categoryFilterUrl = `${GALLERY_PATH}?category=${encodeURIComponent(lesson.category)}`

  const furtherReading = reading[lesson.slug]
  const illustrativeMarkup = note
    ? `        <p class="ex-disclaimer">${controlIcon('info')}<span><strong>Illustrative model.</strong> ${escapeHtml(note)}</span></p>`
    : ''

  const pagerLinks = []
  if (prevLesson) {
    pagerLinks.push(
      `          <a class="ex-pager__link ex-pager__link--prev" href="${escapeHtml(`${GALLERY_PATH}${prevLesson.slug}/`)}">`
        + `<span class="ex-pager__dir">Previous example</span>`
        + `<span class="ex-pager__title">${escapeHtml(prevLesson.title)}</span>`
        + `</a>`
    )
  } else {
    pagerLinks.push(
      `          <a class="ex-pager__link ex-pager__link--prev" href="${GALLERY_PATH}">`
        + `<span class="ex-pager__dir">Back to gallery</span>`
        + `<span class="ex-pager__title">Browse all examples</span>`
        + `</a>`
    )
  }
  if (nextLesson) {
    pagerLinks.push(
      `          <a class="ex-pager__link ex-pager__link--next" href="${escapeHtml(`${GALLERY_PATH}${nextLesson.slug}/`)}">`
        + `<span class="ex-pager__dir">Next example</span>`
        + `<span class="ex-pager__title">${escapeHtml(nextLesson.title)}</span>`
        + `</a>`
    )
  } else {
    pagerLinks.push(
      `          <a class="ex-pager__link ex-pager__link--next" href="${GALLERY_PATH}">`
        + `<span class="ex-pager__dir">All examples</span>`
        + `<span class="ex-pager__title">Explore another category</span>`
        + `</a>`
    )
  }

  const title = `${lesson.pageTitle} | Sruja`
  const description = lesson.summary

  const body = `${renderHeader('lesson')}

    <main id="main" tabindex="-1">
      <article class="ex-lesson">
        <header class="ex-lesson__head">
          <nav class="ex-crumbs" aria-label="Breadcrumb">
            <a href="${GALLERY_PATH}">Architecture gallery</a>
            <span aria-hidden="true">/</span>
            <a href="${escapeHtml(categoryFilterUrl)}">${escapeHtml(lesson.category)}</a>
          </nav>

          <h1>${escapeHtml(lesson.title)}</h1>
          <p class="ex-lesson__question">${escapeHtml(lesson.question)}</p>
          <p class="ex-lesson__summary">${escapeHtml(lesson.summary)}</p>

          ${illustrativeMarkup}
          ${systems.some(item => item.slug === lesson.slug) ? `<a class="sys-deep" href="${systemPath(lesson)}">Explore the full architecture and failure scenarios →</a>` : ''}
        </header>

        <section class="ex-stage" aria-labelledby="diagram-heading">
          ${player('learn-' + lesson.slug, lesson.title)}
          <noscript>Read the steps below, or open the drawing in Sruja with JavaScript enabled.</noscript>
          <h2 id="diagram-heading">Step by step</h2>
          <ol class="ex-steps" id="lesson-steps" aria-label="Walkthrough steps">
${lesson.steps.map(renderStepRow).join('\n')}
          </ol>
          <div class="actions ex-lesson__actions">
            <a class="button" href="${escapeHtml(editUrl)}">Edit in Sruja ${controlIcon('external')}</a>
            <a class="button button--quiet" href="${escapeHtml(presentUrl)}">Present full walkthrough</a>
          </div>
        </section>

        <section class="ex-parts-section" aria-labelledby="parts-heading">
          <h2 id="parts-heading">Parts of this system</h2>
          <ul class="ex-parts">
${lesson.nodes.map(renderPartCard).join('\n')}
          </ul>
        </section>

        <section class="ex-learn" aria-labelledby="concept-heading">
          <div class="ex-learn__block">
            <h2 id="concept-heading">The big idea</h2>
            <p>${escapeHtml(lesson.concept)}</p>
          </div>

          <div class="ex-challenge">
            <h2>Pause and think</h2>
            <p>${escapeHtml(lesson.challenge)}</p>
          </div>

          <details class="ex-answer">
            <summary>Check the answer</summary>
            <p>${escapeHtml(lesson.answer)}</p>
          </details>
          ${furtherReading ? `<p>Further reading · <a href="${furtherReading[1]}">${furtherReading[0]}</a></p>` : ''}
        </section>

        <nav class="ex-pager" aria-label="More architecture examples">
${pagerLinks.join('\n')}
        </nav>
      </article>

      <section class="start">
        <div>
          <h2>Explore the full diagram in Sruja</h2>
          <p>Change a connection, add a retry or failure check, or play the full presentation with your team.</p>
        </div>
        <div class="actions">
          <a class="button button--light" href="${escapeHtml(editUrl)}">Edit in Sruja</a>
          <a class="button ex-button--outline-light" href="${escapeHtml(presentUrl)}">Present walkthrough</a>
        </div>
      </section>
    </main>

${renderFooter()}`

  return renderDocument({
    title,
    description,
    canonicalUrl: `${SITE_ORIGIN}${GALLERY_PATH}${lesson.slug}/`,
    ogType: 'article',
    body,
  })
}

const systemPath = system => `/examples/${system.slug}/system/`
const openSystem = (system, flow) => `${APP_ORIGIN}/?example=system-${system.slug}-${flow.id}`

function player(id, title) {
  return `<iframe class="sys-frame" title="${escapeHtml(title)} in Sruja" src="${APP_ORIGIN}/embed.html?example=${escapeHtml(id)}" allowfullscreen allow="clipboard-write" referrerpolicy="no-referrer"></iframe>`
}

function featuredSystems() {
  const first = systems[0]
  return `<section class="sys-feature" aria-label="Featured systems">
    <div class="sys-wrap">
      <div class="sys-panel">
        <div>
          <h1>Interactive architecture examples</h1>
          <nav class="sys-tabs" aria-label="Featured examples">
            ${systems.map(system => `<a href="${systemPath(system)}" data-example="system-${system.slug}-${system.incident}">${escapeHtml(system.short)}</a>`).join('')}
          </nav>
          ${systems.map((system, index) => `<article class="sys-copy" ${index ? 'hidden' : ''}>
            <h2>${escapeHtml(system.title)}</h2>
            <p>${escapeHtml(system.summary)}</p>
            <p class="sys-question">${escapeHtml(system.intro)}</p>
            <a href="${systemPath(system)}">Explore all ${system.flows.length} scenarios →</a>
            <a href="/examples/${system.slug}/">Start with the basics</a>
          </article>`).join('')}
        </div>
        ${player('system-' + first.slug + '-' + first.incident, first.title)}
      </div>
    </div>
  </section>`
}

export function renderSystem(system) {
  const { title, intro, slug, flows, nodes, edges, experiment } = system
  for (const id of [slug, ...nodes.map(n => n.id), ...edges.map(e => e.id), ...flows.map(f => f.id)]) {
    if (!SLUG_RE.test(id)) throw new Error('Invalid system identifier')
  }
  const incident = flows.find(flow => flow.id === system.incident)
  if (!incident || !flows.some(flow => flow.id === experiment.story)) throw new Error('Unknown walkthrough')
  const lessonUrl = `/examples/${slug}/`
  const app = openSystem(system, flows.find(flow => flow.id === experiment.story))
  const names = new Map(nodes.map(node => [node.id, node.name]))
  const routes = new Map(edges.map(edge => [edge.id, edge]))
  const stories = flows.map(flow => {
    const steps = flow.steps.map((step, index) => {
      const { from, to, label } = routes.get(step.edge)
      const [start, end] = step.type === 'response' ? [to, from] : [from, to]
      const route = `${names.get(start)} → ${names.get(end)}`
      const action = step.type === 'response' ? 'Reply' : step.type === 'timeout' ? 'Timeout' : label
      return `<li><strong>${escapeHtml(route)}</strong> · <b>${escapeHtml(action)}</b><span${flow.id === experiment.story && index === flow.steps.length - 1 ? ` data-other="${escapeHtml(experiment.alternative)}"` : ''}>${escapeHtml(step.caption)}</span>
      </li>`
    }).join('')
    return `<details data-story="${flow.id}">
      <summary>${escapeHtml(flow.name)}</summary>
      <ol>${steps}</ol>
      <a data-present href="${openSystem(system, flow)}&amp;present=1">Present this scenario in Sruja</a>
    </details>`
  }).join('')
  const body = `${renderHeader('lesson')}
    <main id="main" tabindex="-1" class="sys-page">
      <div class="sys-wrap">
        <nav class="sys-breadcrumb" aria-label="Examples"><a href="/examples/">All examples</a> / <a href="${lessonUrl}">Beginner walkthrough</a></nav>
        <header class="sys-heading"><h1>${escapeHtml(title)}</h1>
          <p>${escapeHtml(system.summary)}</p>
          <p class="sys-question">${escapeHtml(intro)}</p>
        </header>
        ${player('system-' + slug + '-' + incident.id, title)}
        <p class="sys-note">These are scripted scenarios. No live services are involved. ${escapeHtml(illustrativeNote(system) ?? '')}</p>
        <section class="sys-lab">
          <div><p class="sys-meta">Design review · ${escapeHtml(experiment.label)}</p>
            <h2>${escapeHtml(experiment.question)}</h2>
            <p>Compare the two settings. Open either drawing in Sruja and check Review for this question.</p>
          </div>
          <div>
            <div class="sys-switch" data-example="system-${slug}-${experiment.story}" role="group" aria-label="Design setting" hidden>
              ${experiment.options.map(option => `<button type="button">${escapeHtml(option)}</button>`).join('')}
            </div>
            <button class="sys-outcome" type="button" hidden>View this scenario ↑</button>
            <div aria-live="polite">${experiment.effects.map((effect, i) => `<div class="sys-effect">
              <strong>${escapeHtml(experiment.options[i])} · ${i ? 'Question cleared' : 'Question open'}</strong>
              <p>${escapeHtml(effect)}</p>
              <a class="button" href="${app}${i ? '-changed' : ''}">Edit this version in Sruja ${controlIcon('external')}</a>
            </div>`).join('')}</div>
          </div>
        </section>
        <section class="sys-stories"><h2>All scenarios</h2>${stories}</section>
        <aside class="sys-scale">
          <h2>Go deeper in Sruja</h2>
          ${slug === 'banking' ? `<a href="${APP_ORIGIN}/?example=payments-platform&amp;present=1">Follow a card payment through four levels of architecture →</a>`
            : slug === 'ride-matching' ? `<a href="${APP_ORIGIN}/?example=ride-hailing">Inspect the 38-component ride-hailing drawing →</a>`
              : `<a href="${APP_ORIGIN}/?example=coding-agent">Inspect the 43-component coding agent drawing →</a>`}
          <p>This separate example opens in the editor.</p>
        </aside>
        <nav class="sys-more" aria-label="Other systems">${systems.filter(item => item.slug !== slug).map(item => `<a href="${systemPath(item)}">${escapeHtml(item.title)} →</a>`).join('')}</nav>
      </div>
    </main>${renderFooter()}`
  return renderDocument({ title: `${title} architecture and failure scenarios | Sruja`, description: intro, canonicalUrl: SITE_ORIGIN + systemPath(system), ogType: 'article', body })
}

// Each guide uses the same drawing for playback and editing.
const guides = [
  {
    path: 'architecture-review/',
    slug: 'banking',
    heading: 'Software architecture review',
    description: 'Review a payment diagram in Sruja. Trace a lost receipt, check whether a retry can move money twice and write a test for the decision.',
    question: 'The transfer went through, but the receipt never arrived. Is it safe to tap Send again?',
    action: 'Review the transfer diagram',
    review: true,
    sections: [
      ['Trace one request', 'In this example the app calls the transfer T42. Follow that ID from the phone to the request log and the ledger. Pause when the ledger records the transfer. The bank knows it succeeded. The phone still has no answer.'],
      ['Change one assumption', 'Imagine the phone assigns a fresh ID to each retry. The service sees a new request and could move the money twice. In the diagram the app sends T42 again, so the service can return the saved receipt.'],
      ['Turn the decision into a test', 'Ask the payments team to drop the first reply after the ledger commits, then replay T42. Check for one transfer and the original receipt. Try a second time while the first request is still in progress. What should the caller see then?'],
    ],
    next: 'Use the <a href="/system-design-review-checklist/#retries">retry questions</a> on your own diagram or see <a href="/examples/checkout-retries/">how retries multiply across services</a>.',
  },
  {
    path: 'cloud-architecture-diagram/',
    slug: 'multi-cloud',
    heading: 'Cloud backend architecture diagram',
    description: 'Edit a cloud architecture diagram with a router, a primary database and a standby. Follow a write across two clouds and test what a failover could lose.',
    question: 'A customer saves a new address just before Cloud A goes offline. Which address will Cloud B show?',
    action: 'Edit the cloud diagram',
    sections: [
      ['Follow a write', 'The router sends the request to the app on Cloud A. Its database saves the address. A separate process copies the change to Cloud B. That gap between the two saves is replica lag.'],
      ['Find the missing update', 'Suppose Cloud A confirms the address at 10:00:05. Cloud B has only received changes through 10:00:02. If traffic switches now, the customer may see the previous address even though the save succeeded.'],
      ['Plan the switch', 'Mark who can stop writes on Cloud A, verify the last change on Cloud B and activate the standby. Decide how much missing data is acceptable. If the team cannot confirm the last write, should the app briefly show a read-only view?'],
    ],
    next: 'Compare this with <a href="/examples/hybrid-cloud/">a shop that keeps selling offline</a>, then use the <a href="/system-design-review-checklist/#data">data recovery questions</a> to review your design.',
  },
]

export function renderGuides(lessons) {
  return guides.map(({ path, slug, heading, description, question, action, review, sections, next }) => {
    const lesson = lessons.find(item => item.slug === slug)
    if (!lesson) throw new Error('Missing guide example: ' + slug)
    const id = 'learn-' + slug
    const body = `${renderHeader('guide')}
    <main id="main" tabindex="-1">
      <article class="ex-lesson">
        <header class="ex-lesson__head">
          <h1>${heading}</h1>
          <p class="ex-lesson__question">${question}</p>
          <div class="actions">
            <a class="button" href="${APP_ORIGIN}/?example=${id}${review ? '&amp;review=1' : ''}">${action}</a>
            <a class="textlink" href="#steps">Read the steps</a>
          </div>
          ${review ? '<p class="ex-lesson__summary">On a phone, tap <strong>Questions</strong> after opening the diagram.</p>' : ''}
        </header>
        ${player(id, lesson.title)}
        <div class="ex-learn" id="steps">
          ${sections.map(([title, copy]) => `<section class="ex-learn__block">
            <h2>${title}</h2>
            <p>${copy}</p>
          </section>`).join('\n')}
          <p>${next}</p>
          <a class="textlink" href="${APP_ORIGIN}/">Draw or import your own system</a>
        </div>
      </article>
    </main>
${renderFooter()}`
    return [path, renderDocument({ title: heading + ' | Sruja', description, canonicalUrl: SITE_ORIGIN + '/' + path, ogType: 'article', body })]
  })
}

export function renderResource(slug, title, description, content) {
  return renderDocument({
    title: title + ' | Sruja',
    description,
    canonicalUrl: SITE_ORIGIN + '/' + slug + '/',
    ogType: 'website',
    resource: true,
    body: `${renderHeader(slug)}
    <main class="resource" id="main" tabindex="-1">
${content}
    </main>
${renderFooter()}`,
  })
}
