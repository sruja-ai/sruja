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
  const category = assertText(lesson.category, 'category', slug)
  if (!CATEGORIES.includes(category)) {
    throw new Error(`Lesson "${slug}": unknown category "${category}". Expected one of: ${CATEGORIES.join(', ')}.`)
  }
  const question = assertText(lesson.question, 'question', slug)
  const summary = assertText(lesson.summary, 'summary', slug)
  const concept = assertText(lesson.concept, 'concept', slug)
  const challenge = assertText(lesson.challenge, 'challenge', slug)
  const answer = assertText(lesson.answer, 'answer', slug)

  if (!Array.isArray(lesson.nodes) || lesson.nodes.length < 2 || lesson.nodes.length > 6) {
    throw new Error(`Lesson "${slug}": "nodes" must be an array of 2 to 6 items (contract: 4 to 6).`)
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
  if (!Array.isArray(lesson.steps) || lesson.steps.length < 1 || lesson.steps.length > 6) {
    throw new Error(`Lesson "${slug}": "steps" must be an array of 1 to 6 items (contract: 4 to 6).`)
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

  return { slug, title, category, question, summary, concept, challenge, answer, nodes, steps }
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

function illustrativeNote(lesson) {
  const haystack = `${lesson.slug} ${lesson.title}`
  const isUber = /\buber\b/i.test(haystack)
  const isCodex = /\bcodex\b/i.test(haystack)
  if (!isUber && !isCodex) return null
  if (isUber && isCodex) {
    return {
      badge: 'Illustrative model',
      text: 'This simplified diagram shows core architectural ideas for learning. It does not represent the actual internal production systems of Uber or Codex.',
    }
  }
  if (isUber) {
    return {
      badge: 'Illustrative model',
      text: 'This simplified diagram teaches the core ideas behind ride-matching systems. It is an illustrative model, not Uber\u2019s actual internal architecture.',
    }
  }
  return {
    badge: 'Illustrative model',
    text: 'This simplified diagram teaches the core ideas behind coding-agent workflows. It is an illustrative model, not OpenAI Codex\u2019s actual internal architecture.',
  }
}

function categorySlug(category) {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function estimateTextWidth(text, fontSize) {
  let units = 0
  for (const ch of text) {
    if ('ilI.,:;\'!|'.includes(ch)) units += 0.34
    else if ('MWQO@#%&'.includes(ch)) units += 0.88
    else if (ch >= 'A' && ch <= 'Z') units += 0.68
    else if (ch === ' ') units += 0.31
    else units += 0.56
  }
  return Math.ceil(units * fontSize)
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
    case 'play':
      return '<svg class="ex-btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 5.5l11 6.5-11 6.5z" fill="currentColor" stroke="none"/></svg>'
    case 'pause':
      return '<svg class="ex-btn-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5.5" width="4" height="13" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="5.5" width="4" height="13" rx="1" fill="currentColor" stroke="none"/></svg>'
    case 'prev':
      return '<svg class="ex-btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>'
    case 'next':
      return '<svg class="ex-btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
    case 'replay':
      return '<svg class="ex-btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/></svg>'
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
      isHorizontal: fromP.row === toP.row,
    }
  })
}

function buildDesktopLayout(lesson) {
  const width = 1000
  const height = 432
  const boxW = 190
  const boxH = 102
  const colX = [120, 500, 880]
  const rowY = [104, 328]
  const nodePos = new Map()
  for (const node of lesson.nodes) {
    nodePos.set(node.id, { x: colX[node.col], y: rowY[node.row], col: node.col, row: node.row })
  }
  return { width, height, boxW, boxH, nodePos, curveUnit: 30, endPad: 2, arrowPad: 7 }
}

function buildPortraitLayout(lesson) {
  const width = 420
  const height = 564
  const boxW = 164
  const boxH = 92
  // Transpose 3x2 grid to 2x3 on phone screens so all nodes stay crisp and readable without scrolling.
  const colX = [98, 322]
  const rowY = [72, 282, 492]
  const nodePos = new Map()
  for (const node of lesson.nodes) {
    nodePos.set(node.id, { x: colX[node.row], y: rowY[node.col], col: node.row, row: node.col })
  }
  return { width, height, boxW, boxH, nodePos, curveUnit: 20, endPad: 2, arrowPad: 7 }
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

function renderSvgDefs(prefix) {
  return `<defs>`
    + `<marker id="${prefix}-arrow" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="8" markerHeight="8" orient="auto-start-reverse">`
    + `<path d="M 1 1.5 L 10.5 6 L 1 10.5 z" fill="#7778ac"/>`
    + `</marker>`
    + `<marker id="${prefix}-arrow-active" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="8.5" markerHeight="8.5" orient="auto-start-reverse">`
    + `<path d="M 1 1.5 L 10.5 6 L 1 10.5 z" fill="#4f46e5"/>`
    + `</marker>`
    + `<marker id="${prefix}-arrow-visited" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="8" markerHeight="8" orient="auto-start-reverse">`
    + `<path d="M 1 1.5 L 10.5 6 L 1 10.5 z" fill="#6366f1"/>`
    + `</marker>`
    + `</defs>`
}

function renderLessonPill(edge, variant, compact) {
  const { idx, step, labelX, labelY, isHorizontal } = edge
  const fontSize = compact ? 11.5 : 11.5
  const textW = estimateTextWidth(step.label, fontSize)
  const badgeR = compact ? 9.5 : 9.5
  const hPad = compact ? 8 : 8
  const pillH = compact ? 24 : 25
  const pillW = badgeR * 2 + 5 + textW + hPad * 2
  // Keep portrait horizontal pills lifted cleanly above the short corridor so they stay legible.
  const cy = compact && isHorizontal ? labelY - 22 : labelY
  const rx = -pillW / 2
  const ry = -pillH / 2
  const bg = variant === 'active' ? '#4f46e5' : '#ffffff'
  const stroke = variant === 'active' ? '#3a32c4' : '#cbd0e2'
  const badgeBg = variant === 'active' ? '#ffffff' : '#eef0fa'
  const badgeInk = variant === 'active' ? '#3a32c4' : '#313558'
  const textColor = variant === 'active' ? '#ffffff' : '#262945'
  const cls = variant === 'active' ? 'dg-pill dg-pill--active' : 'dg-pill'
  const clampedX = compact ? clamp(labelX, pillW / 2 + 6, 420 - pillW / 2 - 6) : labelX

  return `<g class="${cls}" transform="translate(${clampedX.toFixed(1)}, ${cy.toFixed(1)})" data-pill-step="${idx}">`
    + `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="${bg}" stroke="${stroke}" stroke-width="${variant === 'active' ? 1.6 : 1.2}"/>`
    + `<circle cx="${(rx + hPad + badgeR - 1).toFixed(1)}" cy="0" r="${badgeR}" fill="${badgeBg}"/>`
    + `<text x="${(rx + hPad + badgeR - 1).toFixed(1)}" y="0.5" text-anchor="middle" dominant-baseline="central" font-size="${compact ? 10 : 10.5}" font-weight="700" fill="${badgeInk}">${idx + 1}</text>`
    + `<text x="${(rx + hPad + badgeR * 2 + 4).toFixed(1)}" y="0.5" dominant-baseline="central" font-size="${fontSize}" font-weight="${variant === 'active' ? 700 : 600}" fill="${textColor}">${escapeHtml(step.label)}</text>`
    + `</g>`
}

function renderStepDot(edge, compact) {
  const { idx, labelX, labelY } = edge
  const r = compact ? 11.5 : 12
  return `<g class="dg-badge" transform="translate(${labelX.toFixed(1)}, ${labelY.toFixed(1)})" data-badge-step="${idx}">`
    + `<circle r="${r}" fill="#ffffff" stroke="#8589b3" stroke-width="1.5"/>`
    + `<text y="0.5" text-anchor="middle" dominant-baseline="central" font-size="${compact ? 11 : 11.5}" font-weight="700" fill="#262945">${idx + 1}</text>`
    + `</g>`
}

function renderLessonNode(node, pos, boxW, boxH, compact) {
  const meta = NODE_TYPES[node.type] ?? NODE_TYPES.service
  const x = pos.x - boxW / 2
  const y = pos.y - boxH / 2
  const rx = compact ? 13 : 15
  const iconSize = compact ? 30 : 36
  const nameLines = wrapLines(node.name, compact ? 14 : 16)
  const nameFont = compact ? 14 : 15.5
  const typeFont = compact ? 10.5 : 11

  let textMarkup = ''
  if (compact) {
    const startY = nameLines.length > 1 ? y + 52 : y + 58
    textMarkup = nameLines.map((line, li) =>
      `<text x="${pos.x.toFixed(1)}" y="${(startY + li * 16).toFixed(1)}" text-anchor="middle" font-family="var(--display)" font-size="${nameFont}" font-weight="700" fill="#14142b">${escapeHtml(line)}</text>`
    ).join('')
    return `<g class="dg-node" data-node-id="${escapeHtml(node.id)}" data-node-type="${escapeHtml(node.type)}">`
      + `<rect class="dg-node-ring" x="${(x - 4).toFixed(1)}" y="${(y - 4).toFixed(1)}" width="${boxW + 8}" height="${boxH + 8}" rx="${rx + 3}" fill="none" stroke="transparent" stroke-width="2.5"/>`
      + `<rect class="dg-node-box" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${boxW}" height="${boxH}" rx="${rx}" fill="#ffffff" stroke="${meta.border}" stroke-width="1.6"/>`
      + renderIconBadge(node.type, x + 12, y + 11, iconSize, 0.78)
      + `<text x="${(x + 12 + iconSize + 8).toFixed(1)}" y="${(y + 11 + iconSize / 2 + 0.5).toFixed(1)}" dominant-baseline="central" font-size="${typeFont}" font-weight="700" letter-spacing="0.02em" fill="${meta.ink}">${escapeHtml(meta.label)}</text>`
      + textMarkup
      + `<title>${escapeHtml(node.name)} (${escapeHtml(meta.label)}): ${escapeHtml(node.note)}</title>`
      + `</g>`
  }

  const nameY = nameLines.length > 1 ? y + 60 : y + 67
  textMarkup = nameLines.map((line, li) =>
    `<text x="${(x + 16).toFixed(1)}" y="${(nameY + li * 19).toFixed(1)}" font-family="var(--display)" font-size="${nameFont}" font-weight="700" fill="#14142b">${escapeHtml(line)}</text>`
  ).join('')

  return `<g class="dg-node" data-node-id="${escapeHtml(node.id)}" data-node-type="${escapeHtml(node.type)}">`
    + `<rect class="dg-node-ring" x="${(x - 4).toFixed(1)}" y="${(y - 4).toFixed(1)}" width="${boxW + 8}" height="${boxH + 8}" rx="${rx + 3}" fill="none" stroke="transparent" stroke-width="2.5"/>`
    + `<rect class="dg-node-box" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${boxW}" height="${boxH}" rx="${rx}" fill="#ffffff" stroke="${meta.border}" stroke-width="1.6"/>`
    + renderIconBadge(node.type, x + 15, y + 13, iconSize, 0.92)
    + `<text x="${(x + 15 + iconSize + 10).toFixed(1)}" y="${(y + 13 + iconSize / 2 + 0.5).toFixed(1)}" dominant-baseline="central" font-size="${typeFont}" font-weight="700" letter-spacing="0.025em" fill="${meta.ink}">${escapeHtml(meta.label)}</text>`
    + textMarkup
    + `<title>${escapeHtml(node.name)} (${escapeHtml(meta.label)}): ${escapeHtml(node.note)}</title>`
    + `</g>`
}

function renderLessonSvg(lesson, variant) {
  const isCompact = variant === 'portrait'
  const layout = isCompact ? buildPortraitLayout(lesson) : buildDesktopLayout(lesson)
  const edges = computeEdgeGeometry(lesson, layout)
  const prefix = `dg-${lesson.slug}-${variant}`

  const baseEdges = edges.map((edge) =>
    `<g class="dg-edge" data-edge-step="${edge.idx}" data-from="${escapeHtml(edge.step.from)}" data-to="${escapeHtml(edge.step.to)}" role="button" tabindex="-1" aria-label="Step ${edge.idx + 1}: ${escapeHtml(edge.step.fromNode.name)} to ${escapeHtml(edge.step.toNode.name)}, ${escapeHtml(edge.step.label)}">`
      + `<path class="dg-edge-hit" d="${edge.d}" fill="none" stroke="transparent" stroke-width="22"/>`
      + `<path class="dg-edge-line" data-path-step="${edge.idx}" d="${edge.d}" fill="none" stroke="#7778ac" stroke-width="2.1" stroke-linecap="round" marker-end="url(#${prefix}-arrow)"/>`
      + `<title>Step ${edge.idx + 1}: ${escapeHtml(edge.step.label)} — ${escapeHtml(edge.step.caption)}</title>`
      + `</g>`
  ).join('')

  const staticLabels = edges.map((edge) =>
    isCompact ? renderStepDot(edge, true) : renderLessonPill(edge, 'idle', false)
  ).join('')

  const nodesMarkup = lesson.nodes.map((node) =>
    renderLessonNode(node, layout.nodePos.get(node.id), layout.boxW, layout.boxH, isCompact)
  ).join('')

  // Store pre-rendered active pill markup so JS can promote the active edge on top without layout math.
  const activeOverlayItems = edges.map((edge) =>
    `<g class="dg-active-item" data-active-step="${edge.idx}" hidden>`
      + `<path class="dg-active-line" d="${edge.d}" fill="none" stroke="#4f46e5" stroke-width="3.2" stroke-linecap="round" marker-end="url(#${prefix}-arrow-active)"/>`
      + `<path class="dg-active-flow" d="${edge.d}" fill="none" stroke="#a5b4fc" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="10 14"/>`
      + renderLessonPill(edge, 'active', isCompact)
      + `<circle class="dg-packet" r="${isCompact ? 5.5 : 6}" fill="#4f46e5" stroke="#ffffff" stroke-width="2" opacity="0"/>`
      + `</g>`
  ).join('')

  const cls = isCompact ? 'dg-svg dg-svg--portrait' : 'dg-svg dg-svg--desktop'
  return `<svg class="${cls}" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" data-diagram-variant="${variant}" data-marker-idle="url(#${prefix}-arrow)" data-marker-visited="url(#${prefix}-arrow-visited)" aria-hidden="true">`
    + renderSvgDefs(prefix)
    + `<g class="dg-layer-edges">${baseEdges}</g>`
    + `<g class="dg-layer-nodes">${nodesMarkup}</g>`
    + `<g class="dg-layer-labels">${staticLabels}</g>`
    + `<g class="dg-layer-active">${activeOverlayItems}</g>`
    + `</svg>`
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

function renderDocument({ title, description, canonicalUrl, ogType, body }) {
  const safeTitle = escapeHtml(title)
  const safeDesc = escapeHtml(description)
  const safeCanonical = escapeHtml(canonicalUrl)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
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
    <link rel="stylesheet" href="/examples/gallery.css" />
    <script src="/examples/gallery.js" defer></script>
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
        <a class="bar__link ex-nav-keep" href="${GALLERY_PATH}"${examplesCurrent}>Examples</a>
        <a class="bar__link" href="https://github.com/sruja-ai/sruja/blob/main/docs/README.md">Docs</a>
        <a class="bar__link" href="https://github.com/sruja-ai/sruja">GitHub</a>
        <a class="button button--small" href="${APP_ORIGIN}/">Open Sruja</a>
      </nav>
    </header>`
}

function renderFooter() {
  return `    <footer>
      <p>Sruja means creation. Open source under MIT or Apache 2.0.</p>
      <nav aria-label="Footer">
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
    ? `<span class="ex-illustrative-tag">${escapeHtml(note.badge)}</span>`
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

  const title = 'Architecture Gallery: learn how real systems work | Sruja'
  const description = 'Step through beginner-friendly visual diagrams of AI workflows, infrastructure patterns, and everyday systems, then open any example in Sruja to edit and present.'

  const body = `${renderHeader('gallery')}

    <main id="main" tabindex="-1">
      <section class="ex-hero">
        <div class="ex-hero__copy">
          <h1>Learn how systems fit together, <span>one arrow at a time.</span></h1>
          <p class="ex-hero__lead">Short, plain-language diagrams covering AI tools, reliable infrastructure, and everyday apps. Step through each flow here, then open the full diagram in Sruja to edit or present it.</p>
        </div>
        <div class="ex-hero__actions">
          <a class="button" href="${APP_ORIGIN}/">Draw your own system</a>
          <a class="button button--quiet" href="/system-design-review-checklist/">Review checklist</a>
        </div>
      </section>

      <section class="ex-catalog" aria-labelledby="catalog-title">
        <div class="ex-toolbar">
          <h2 id="catalog-title" class="ex-sr-only">Browse examples</h2>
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
              <button class="ex-step__trigger" type="button" data-jump-step="${idx}" disabled>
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
              </button>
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
  const catClass = `ex-cat-pill ex-cat-pill--${categorySlug(lesson.category)}`
  const categoryFilterUrl = `${GALLERY_PATH}?category=${encodeURIComponent(lesson.category)}`

  const firstStep = lesson.steps[0]
  const progressSegments = lesson.steps.map((step, idx) =>
    `<button class="ex-seg" type="button" data-jump-step="${idx}" aria-label="Go to step ${idx + 1}: ${escapeHtml(step.label)}" aria-pressed="${idx === 0 ? 'true' : 'false'}"></button>`
  ).join('')

  const illustrativeMarkup = note
    ? `        <p class="ex-disclaimer">${controlIcon('info')}<span><strong>${escapeHtml(note.badge)}:</strong> ${escapeHtml(note.text)}</span></p>`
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

  const title = `${lesson.title} — Architecture Gallery | Sruja`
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

          <div class="ex-card__tags">
            <span class="${escapeHtml(catClass)}">${escapeHtml(lesson.category)}</span>
            ${note ? `<span class="ex-illustrative-tag">${escapeHtml(note.badge)}</span>` : ''}
          </div>

          <h1>${escapeHtml(lesson.title)}</h1>
          <p class="ex-lesson__question">${escapeHtml(lesson.question)}</p>
          <p class="ex-lesson__summary">${escapeHtml(lesson.summary)}</p>

          ${illustrativeMarkup}

          <div class="actions ex-lesson__actions">
            <a class="button" href="${escapeHtml(editUrl)}">Edit in Sruja ${controlIcon('external')}</a>
            <a class="button button--quiet" href="${escapeHtml(presentUrl)}">Present full walkthrough</a>
          </div>
        </header>

        <section class="ex-stage" id="lesson-stage" aria-labelledby="diagram-heading" data-step-count="${lesson.steps.length}" data-active-step="0">
          <div class="ex-stage__head">
            <h2 id="diagram-heading" class="ex-stage__title">How the pieces talk to each other</h2>
            <p class="ex-stage__counter" id="step-counter" aria-live="polite" aria-atomic="true" hidden>Step 1 of ${lesson.steps.length}</p>
          </div>

          <div class="ex-controls" id="lesson-controls" role="group" aria-label="Diagram walkthrough controls" hidden>
            <button class="ex-ctrl-btn ex-ctrl-btn--primary" type="button" id="ctrl-play" data-playing="false" aria-pressed="false">
              <span class="ex-ctrl-icon-play">${controlIcon('play')}</span>
              <span class="ex-ctrl-icon-pause" hidden>${controlIcon('pause')}</span>
              <span id="ctrl-play-label">Play</span>
            </button>
            <button class="ex-ctrl-btn" type="button" id="ctrl-prev" aria-label="Previous step">${controlIcon('prev')}<span>Previous</span></button>
            <button class="ex-ctrl-btn" type="button" id="ctrl-next" aria-label="Next step"><span>Next</span>${controlIcon('next')}</button>
            <button class="ex-ctrl-btn ex-ctrl-btn--quiet" type="button" id="ctrl-replay" aria-label="Replay walkthrough from step 1">${controlIcon('replay')}<span>Replay</span></button>
          </div>

          <div class="ex-progress" id="lesson-progress" role="group" aria-label="Jump to step" hidden>
            ${progressSegments}
          </div>

          <div class="ex-canvas" id="diagram-canvas">
            ${renderLessonSvg(lesson, 'desktop')}
            ${renderLessonSvg(lesson, 'portrait')}
          </div>

          <div class="ex-spotlight" id="step-spotlight" aria-live="polite" aria-atomic="true" hidden>
            <span class="ex-spotlight__badge" id="spotlight-num">1</span>
            <div class="ex-spotlight__body">
              <p class="ex-spotlight__route" id="spotlight-route">${escapeHtml(firstStep.fromNode.name)} \u2192 ${escapeHtml(firstStep.toNode.name)} · ${escapeHtml(firstStep.label)}</p>
              <p class="ex-spotlight__caption" id="spotlight-caption">${escapeHtml(firstStep.caption)}</p>
            </div>
          </div>

          <noscript>
            <p class="ex-noscript-note">Every step of this diagram is listed below in order. Numbered circles on the arrows match the steps below.</p>
          </noscript>

          <p class="ex-steps-label" id="steps-list-label" hidden>All steps (select any step to jump there)</p>
          <ol class="ex-steps" id="lesson-steps" aria-label="Walkthrough steps">
${lesson.steps.map(renderStepRow).join('\n')}
          </ol>
        </section>

        <section class="ex-parts-section" aria-labelledby="parts-heading">
          <h2 id="parts-heading">Parts of this system</h2>
          <p class="ex-section-lead">Each block plays one clear role. Together, they keep the work easy to follow and change.</p>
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

          <details class="ex-answer" open>
            <summary>Check the answer</summary>
            <p>${escapeHtml(lesson.answer)}</p>
          </details>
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
