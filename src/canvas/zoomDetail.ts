/*
 * Controls how much detail the canvas draws when zoomed out, without re-rendering nodes on every
 * zoom step. Nothing here is saved in the diagram or read by exports.
 */

import { boxesOverlap, crossesBoxEdge } from './labelBoxes.ts'
import type { LabelBox } from './labelBoxes.ts'

export type ZoomDetail = 'full' | 'low'

/** Zoom level below which secondary canvas detail hides (below the 0.6 readable-fit floor). */
export const ZOOM_DETAIL_ENTER_LOW = 0.55

/** Zoom level at or above which full canvas detail returns (hysteresis gap prevents flicker). */
export const ZOOM_DETAIL_EXIT_LOW = 0.62

/** Minimum on-screen height of block and group names in pixels when zoomed out. */
export const MIN_SCREEN_NAME_PX = 11

/** Target on-screen font size for block names when zoomed out (buffer avoids subpixel dips under 11 px). */
export const LOW_ZOOM_BLOCK_PX = 11.2

// Match --text-block and --text-group.
const BLOCK_FONT_PX = 13
const GROUP_FONT_PX = 12

/** Preferred on-screen font sizes for group names when zoomed out, falling back toward 11.2 px. */
const GROUP_CANDIDATE_PX = [14, 13, 12, LOW_ZOOM_BLOCK_PX] as const

const BLOCK_PAD_X = 10
const BLOCK_PAD_Y = 8
const GROUP_PAD_X = 8
const GROUP_PAD_Y = 12
const LINE_HEIGHT_RATIO = 1.05

/**
 * Returns the next zoom-detail mode with hysteresis around the threshold so small wheel or pinch
 * movements do not flicker between modes.
 */
export function nextZoomDetail(current: ZoomDetail, zoom: number): ZoomDetail {
  if (current === 'full' && zoom < ZOOM_DETAIL_ENTER_LOW) return 'low'
  if (current === 'low' && zoom >= ZOOM_DETAIL_EXIT_LOW) return 'full'
  return current
}

export type TextMeasure = (text: string, fontSizePx: number) => number

export type LowZoomFit =
  | { shown: false }
  | { shown: true; fontSizePx: number; wrap: boolean }

/** Returns the narrowest two-line word break for `name` using `measure`, or null for single words. */
function bestTwoLineWidth(name: string, fontSizePx: number, measure: TextMeasure): number | null {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return null
  let best = Infinity
  for (let split = 1; split < words.length; split++) {
    const first = words.slice(0, split).join(' ')
    const second = words.slice(split).join(' ')
    const widest = Math.max(measure(first, fontSizePx), measure(second, fontSizePx))
    if (widest < best) best = widest
  }
  return best
}

/** True if `name` fits within `maxWidth` on at most two word-wrapped lines using `measure`. */
function fitsTwoLines(name: string, fontSizePx: number, maxWidth: number, measure: TextMeasure): boolean {
  const widest = bestTwoLineWidth(name, fontSizePx, measure)
  return widest !== null && widest <= maxWidth
}

/**
 * Decides whether a block or group name fits inside its box at or above `MIN_SCREEN_NAME_PX` on
 * screen at `zoom`, given its box size in canvas units. Returns `{ shown: false }` rather than
 * shrinking below the readable floor or overflowing the box.
 */
export function fitNameAtZoom(
  name: string,
  boxWidth: number,
  boxHeight: number,
  zoom: number,
  kind: 'block' | 'group',
  measure: TextMeasure,
): LowZoomFit {
  const trimmed = name.trim()
  if (!trimmed || !Number.isFinite(zoom) || zoom <= 0) return { shown: false }

  const padX = kind === 'group' ? GROUP_PAD_X : BLOCK_PAD_X
  const padY = kind === 'group' ? GROUP_PAD_Y : BLOCK_PAD_Y
  const availW = boxWidth - padX
  const availH = boxHeight - padY
  if (availW <= 0 || availH <= 0) return { shown: false }

  const candidates = kind === 'group' ? GROUP_CANDIDATE_PX : [LOW_ZOOM_BLOCK_PX]
  const baseCanvasPx = kind === 'group' ? GROUP_FONT_PX : BLOCK_FONT_PX

  // Prefer a single readable line before wrapping so names stay compact inside their boxes.
  for (const screenPx of candidates) {
    const fontSizePx = Math.max(baseCanvasPx, screenPx / zoom)
    const lineH = fontSizePx * LINE_HEIGHT_RATIO
    if (lineH <= availH && measure(trimmed, fontSizePx) <= availW) {
      return { shown: true, fontSizePx, wrap: false }
    }
  }
  for (const screenPx of candidates) {
    const fontSizePx = Math.max(baseCanvasPx, screenPx / zoom)
    const lineH = fontSizePx * LINE_HEIGHT_RATIO
    if (lineH * 2 <= availH && fitsTwoLines(trimmed, fontSizePx, availW, measure)) {
      return { shown: true, fontSizePx, wrap: true }
    }
  }
  return { shown: false }
}

/** Quantizes zoom so DOM label measurements run only on meaningful zoom steps during gestures. */
export function zoomMeasureBucket(zoom: number): number {
  return Math.round(zoom * 50)
}

let cachedContext: CanvasRenderingContext2D | null | undefined

function textWidthMeasurer(fontFamily: string, fontWeight: string, letterSpacingEm = 0): TextMeasure {
  if (cachedContext === undefined) {
    cachedContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  }
  const ctx = cachedContext
  if (!ctx) {
    return (text, fontSizePx) => text.length * fontSizePx * (0.56 + letterSpacingEm)
  }
  return (text, fontSizePx) => {
    ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`
    return ctx.measureText(text).width + text.length * fontSizePx * letterSpacingEm
  }
}

export type BlockNameCandidate = {
  id: string
  /** Number of connections touching this block; higher wins when two names compete. */
  connections: number
  /** The block's own box. Names must stay inside it. */
  box: LabelBox
  /** True when the chosen layout fits inside the block's own box. Placed first without extra gap. */
  fitsInBox?: boolean
  /** Single-line rendered name bounds, or null if clipped. */
  label: LabelBox | null
  /** Optional balanced two-line fallback bounds when one line does not fit. */
  wrappedLabel?: LabelBox | null
}

export type BlockNameChoice = {
  wrap: boolean
}

/**
 * Picks which block names stay visible at low zoom without overflowing their own box or
 * overlapping another shown name, a group title, a blocker badge, or a different block's box.
 * Candidates with `fitsInBox === false` are skipped. Higher connection count wins when two names
 * compete and ties break by id. If a single line does not fit, an optional two-line fallback is
 * tried.
 */
export function selectVisibleBlockNames(
  candidates: readonly BlockNameCandidate[],
  obstacles: readonly LabelBox[],
  pad = 0,
  allBlockBoxes: readonly { id: string; box: LabelBox }[] = candidates,
): Map<string, BlockNameChoice> {
  const shown = new Map<string, BlockNameChoice>()
  const placedNames: LabelBox[] = []
  const sorted = [...candidates]
    .filter((candidate) => candidate.fitsInBox !== false)
    .sort((a, b) => {
      const aFits = a.fitsInBox === true
      const bFits = b.fitsInBox === true
      if (aFits !== bFits) return aFits ? -1 : 1
      if (b.connections !== a.connections) return b.connections - a.connections
      return a.id.localeCompare(b.id)
    })

  const isClear = (id: string, rect: LabelBox, gap: number): boolean => {
    if (obstacles.some((obs) => boxesOverlap(rect, obs, gap))) return false
    if (allBlockBoxes.some((other) => other.id !== id && boxesOverlap(rect, other.box, gap))) return false
    if (placedNames.some((placed) => boxesOverlap(rect, placed, gap))) return false
    return true
  }

  for (const candidate of sorted) {
    const { id, label, wrappedLabel, fitsInBox } = candidate
    const oneLineGap = fitsInBox ? 0 : pad
    if (label && isClear(id, label, oneLineGap)) {
      shown.set(id, { wrap: false })
      placedNames.push(label)
      continue
    }
    if (wrappedLabel && isClear(id, wrappedLabel, pad)) {
      shown.set(id, { wrap: true })
      placedNames.push(wrappedLabel)
    }
  }

  return shown
}

/**
 * Updates low-zoom name visibility and sizing directly on the DOM inside `surface` in two phases
 * (measure all rects first, then write all attributes/styles) so panning and zooming avoid layout
 * thrashing. Group titles and blocker badges are obstacles; block names that cannot appear
 * without overlap are hidden and fall back to their centred type icon. A group name floats above
 * its top border unless that would cover a group name already placed or cross the edge of another
 * group, as a zone's would its lake's or the bottom of the zone above it: then it stays inside the
 * group (`data-title-inside`).
 */
export function applyLowZoomLabels(
  surface: HTMLElement,
  detail: ZoomDetail,
  zoom: number,
  connections: ReadonlyMap<string, number> = new Map(),
): void {
  const groups = surface.querySelectorAll<HTMLElement>('.react-flow__node[data-id] > .group')
  const blocks = surface.querySelectorAll<HTMLElement>('.react-flow__node[data-id] > .block')
  if (detail === 'full') {
    for (const el of groups) {
      el.removeAttribute('data-name-hidden')
      el.removeAttribute('data-name-shown')
      el.removeAttribute('data-name-wrap')
      el.removeAttribute('data-title-inside')
      el.style.removeProperty('--low-zoom-font')
    }
    for (const el of blocks) {
      el.removeAttribute('data-name-hidden')
      el.removeAttribute('data-name-shown')
      el.removeAttribute('data-name-wrap')
      el.style.removeProperty('--low-zoom-font')
      el.style.removeProperty('--low-zoom-wrap-w')
    }
    return
  }

  if (!Number.isFinite(zoom) || zoom <= 0) return

  // Phase 1: Read geometry and measure all candidate text without mutating the DOM.
  const surfaceRect = surface.getBoundingClientRect()
  const fontFamily = getComputedStyle(surface).fontFamily || 'system-ui, sans-serif'
  const measure = textWidthMeasurer(fontFamily, '600')
  // Match .group__title { letter-spacing: 0.01em } in nodes.css.
  const groupMeasure = textWidthMeasurer(fontFamily, '600', 0.01)
  const toScreen = (rect: DOMRect): LabelBox => ({
    x: rect.left - surfaceRect.left,
    y: rect.top - surfaceRect.top,
    w: rect.width,
    h: rect.height,
  })

  const groupWrites: Array<{ el: HTMLElement; fit: LowZoomFit; inside: boolean }> = []
  const obstacles: LabelBox[] = []
  const placedTitles: LabelBox[] = []

  // groups is a NodeList, which has no flatMap of its own.
  const groupPlans = [...groups].flatMap((el) => {
    const wrapper = el.parentElement
    const nameEl = el.querySelector<HTMLElement>('.group__name')
    if (!wrapper || !nameEl) return []
    const box = toScreen(wrapper.getBoundingClientRect())
    const width = Number.parseFloat(wrapper.style.width) || box.w / zoom
    const height = Number.parseFloat(wrapper.style.height) || box.h / zoom
    const parts = nameEl.querySelectorAll<HTMLElement>('.block__line')
    const rawName = parts.length > 0
      ? [...parts].map((part) => part.textContent ?? '').join(' ')
      : (nameEl.textContent ?? '')
    return [{ el, box, width, rawName, fit: fitNameAtZoom(rawName, width, height, zoom, 'group', groupMeasure) }]
  })
  // A group is placed before the groups inside it, which are smaller, so each nested name is kept clear of its parent's.
  groupPlans.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h || a.box.y - b.box.y || a.box.x - b.box.x)
  const groupBoxes = groupPlans.map((plan) => plan.box)

  for (const { el, box, width, rawName, fit } of groupPlans) {
    if (!fit.shown) {
      groupWrites.push({ el, fit, inside: false })
      continue
    }
    const textW = Math.min(width, fit.wrap ? width - GROUP_PAD_X : groupMeasure(rawName.trim(), fit.fontSizePx))
    const titleH = (fit.wrap ? 2 : 1) * fit.fontSizePx * LINE_HEIGHT_RATIO * zoom + 4 * zoom
    const titleW = textW * zoom + 8 * zoom
    // A name floats just above its group's top border. Where that would cover a name already placed, as a zone's would
    // its lake's, or run over the edge of another group, as a zone's would the bottom of the zone above it, it stays
    // inside the group's own top edge instead.
    const above: LabelBox = { x: box.x, y: box.y - 4 * zoom - titleH, w: titleW, h: titleH }
    const inside = crossesBoxEdge(above, groupBoxes) || placedTitles.some((placed) => boxesOverlap(above, placed))
    const title = inside ? { ...above, y: box.y } : above
    placedTitles.push(title)
    obstacles.push(title)
    groupWrites.push({ el, fit, inside })
  }

  // Blocker badges stay visible at low zoom and must never be covered by a block name.
  for (const badge of surface.querySelectorAll<HTMLElement | SVGGElement>('.block__badge.is-blocking, .link__badge.is-blocking')) {
    const r = badge.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) obstacles.push(toScreen(r))
  }

  const blockCandidates: BlockNameCandidate[] = []
  const allBlockBoxes: Array<{ id: string; box: LabelBox }> = []
  const blockEls = new Map<string, { el: HTMLElement; fit: LowZoomFit; wrapWidthPx: number | null }>()
  const inFrame = (r: LabelBox) =>
    r.x >= 4 && r.x + r.w <= surfaceRect.width - 4 && r.y >= 4 && r.y + r.h <= surfaceRect.height - 4

  for (const el of blocks) {
    const wrapper = el.parentElement
    const id = wrapper?.getAttribute('data-id')
    if (!wrapper || !id) continue
    const box = toScreen(wrapper.getBoundingClientRect())
    allBlockBoxes.push({ id, box })
    const nameEl = el.querySelector<HTMLElement>('.block__name')
    if (!nameEl) continue
    const parts = nameEl.querySelectorAll<HTMLElement>('.block__line')
    const rawName = (parts.length > 0
      ? [...parts].map((part) => part.textContent ?? '').join(' ')
      : (nameEl.textContent ?? '')).trim()
    if (!rawName) continue
    const width = Number.parseFloat(wrapper.style.width) || box.w / zoom
    const height = Number.parseFloat(wrapper.style.height) || box.h / zoom
    const fit = fitNameAtZoom(rawName, width, height, zoom, 'block', measure)
    const twoLineCanvasW = fit.shown && fit.wrap ? bestTwoLineWidth(rawName, fit.fontSizePx, measure) : null
    const wrapWidthPx = twoLineCanvasW !== null
      ? Math.min(Math.max(0, Math.floor(width - BLOCK_PAD_X)), Math.ceil(twoLineCanvasW) + 4)
      : null
    blockEls.set(id, { el, fit, wrapWidthPx })
    if (!fit.shown) continue

    const labelW = Math.ceil(measure(rawName, fit.fontSizePx) * zoom) + 2
    const labelScreenH = Math.ceil(fit.fontSizePx * zoom * LINE_HEIGHT_RATIO) + 2
    const oneLine: LabelBox = {
      x: box.x + (box.w - labelW) / 2,
      y: box.y + (box.h - labelScreenH) / 2,
      w: labelW,
      h: labelScreenH,
    }
    const twoLineH = Math.ceil(2 * fit.fontSizePx * zoom * LINE_HEIGHT_RATIO) + 2
    const wrapped: LabelBox | null = twoLineCanvasW !== null
      ? (() => {
          const w = Math.ceil(twoLineCanvasW * zoom) + 2
          const rect: LabelBox = { x: box.x + (box.w - w) / 2, y: box.y + (box.h - twoLineH) / 2, w, h: twoLineH }
          return inFrame(rect) ? rect : null
        })()
      : null
    const label = !fit.wrap && inFrame(oneLine) ? oneLine : null
    if (!label && !wrapped) continue
    blockCandidates.push({
      id,
      connections: connections.get(id) ?? 0,
      box,
      fitsInBox: true,
      label,
      wrappedLabel: fit.wrap ? wrapped : null,
    })
  }

  const shownBlocks = selectVisibleBlockNames(blockCandidates, obstacles, 4, allBlockBoxes)

  // Phase 2: Write all DOM attributes and styles without further layout reads.
  for (const { el, fit, inside } of groupWrites) {
    if (!fit.shown) {
      el.setAttribute('data-name-hidden', 'true')
      el.removeAttribute('data-name-shown')
      el.removeAttribute('data-name-wrap')
      el.removeAttribute('data-title-inside')
      el.style.removeProperty('--low-zoom-font')
    } else {
      el.removeAttribute('data-name-hidden')
      el.setAttribute('data-name-shown', 'true')
      if (fit.wrap) el.setAttribute('data-name-wrap', 'true')
      else el.removeAttribute('data-name-wrap')
      if (inside) el.setAttribute('data-title-inside', 'true')
      else el.removeAttribute('data-title-inside')
      el.style.setProperty('--low-zoom-font', `${fit.fontSizePx.toFixed(1)}px`)
    }
  }

  for (const [id, { el, fit, wrapWidthPx }] of blockEls) {
    const choice = shownBlocks.get(id)
    if (!choice || !fit.shown) {
      el.setAttribute('data-name-hidden', 'true')
      el.removeAttribute('data-name-shown')
      el.removeAttribute('data-name-wrap')
      el.style.removeProperty('--low-zoom-font')
      el.style.removeProperty('--low-zoom-wrap-w')
    } else if (choice.wrap && wrapWidthPx !== null) {
      el.removeAttribute('data-name-hidden')
      el.setAttribute('data-name-shown', 'true')
      el.setAttribute('data-name-wrap', 'true')
      el.style.setProperty('--low-zoom-font', `${fit.fontSizePx.toFixed(1)}px`)
      el.style.setProperty('--low-zoom-wrap-w', `${wrapWidthPx}px`)
    } else {
      el.removeAttribute('data-name-hidden')
      el.setAttribute('data-name-shown', 'true')
      el.removeAttribute('data-name-wrap')
      el.style.setProperty('--low-zoom-font', `${fit.fontSizePx.toFixed(1)}px`)
      el.style.removeProperty('--low-zoom-wrap-w')
    }
  }
}
