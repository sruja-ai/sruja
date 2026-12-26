/*
 * Controls how much detail the canvas draws when zoomed out, without re-rendering nodes on every
 * zoom step. Nothing here is saved in the diagram or read by exports.
 */

export type ZoomDetail = 'full' | 'low'

/** Zoom level below which secondary canvas detail hides (below the 0.6 readable-fit floor). */
export const ZOOM_DETAIL_ENTER_LOW = 0.55

/** Zoom level at or above which full canvas detail returns (hysteresis gap prevents flicker). */
export const ZOOM_DETAIL_EXIT_LOW = 0.62

/** Minimum on-screen height of block and group names in pixels when zoomed out. */
export const MIN_SCREEN_NAME_PX = 11

/** Target on-screen font size for block names when zoomed out (buffer avoids subpixel dips under 11 px). */
export const LOW_ZOOM_BLOCK_PX = 11.2

/** Preferred on-screen font size for group names when zoomed out, falling back toward 11.2 px. */
const GROUP_CANDIDATE_PX = [14, 13, 12, 11.2] as const

const BLOCK_PAD_X = 6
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

/** True if `name` fits within `maxWidth` on at most two word-wrapped lines using `measure`. */
function fitsTwoLines(name: string, fontSizePx: number, maxWidth: number, measure: TextMeasure): boolean {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return false
  let best = Infinity
  for (let split = 1; split < words.length; split++) {
    const first = words.slice(0, split).join(' ')
    const second = words.slice(split).join(' ')
    const widest = Math.max(measure(first, fontSizePx), measure(second, fontSizePx))
    if (widest < best) best = widest
  }
  return best <= maxWidth
}

/**
 * Decides whether a block or group name fits cleanly at or above `MIN_SCREEN_NAME_PX` on screen at
 * `zoom`, given its box size in canvas units. Returns `{ shown: false }` rather than shrinking
 * below the readable floor or overflowing the box.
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
  const baseCanvasPx = kind === 'group' ? 12 : 13

  // Prefer a single readable line before wrapping so group headers stay compact above their boxes.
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

function textWidthMeasurer(fontFamily: string, fontWeight: string): TextMeasure {
  if (cachedContext === undefined) {
    cachedContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  }
  const ctx = cachedContext
  if (!ctx) {
    return (text, fontSizePx) => text.length * fontSizePx * 0.56
  }
  return (text, fontSizePx) => {
    ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`
    return ctx.measureText(text).width
  }
}

/** Screen or canvas rectangle used for low-zoom overlap checks. */
export type LabelBox = { x: number; y: number; w: number; h: number }

export type BlockNameCandidate = {
  id: string
  /** Number of connections touching this block; higher wins when two names compete. */
  connections: number
  /** The block's own box. A name may extend past it, but must not cover another block. */
  box: LabelBox
  /** The rendered name bounds at or above `MIN_SCREEN_NAME_PX` on screen. */
  label: LabelBox
}

export function boxesOverlap(a: LabelBox, b: LabelBox, pad = 0): boolean {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  )
}

/**
 * Picks which block names stay visible at low zoom without overlapping another shown name, a group
 * title, a blocker badge, or a different block's box. When names compete, the block with more
 * connections wins; ties break by id so the result is stable.
 */
export function selectVisibleBlockNames(
  candidates: readonly BlockNameCandidate[],
  obstacles: readonly LabelBox[],
  pad = 0,
  allBlockBoxes: readonly { id: string; box: LabelBox }[] = candidates,
): Set<string> {
  const shown = new Set<string>()
  const placedNames: LabelBox[] = []
  const sorted = [...candidates].sort((a, b) => {
    if (b.connections !== a.connections) return b.connections - a.connections
    return a.id.localeCompare(b.id)
  })

  for (const candidate of sorted) {
    const { id, label } = candidate
    if (obstacles.some((obs) => boxesOverlap(label, obs, pad))) continue
    if (allBlockBoxes.some((other) => other.id !== id && boxesOverlap(label, other.box, pad))) continue
    if (placedNames.some((placed) => boxesOverlap(label, placed, pad))) continue
    shown.add(id)
    placedNames.push(label)
  }

  return shown
}

/**
 * Updates low-zoom name visibility and sizing directly on the DOM inside `surface` in two passes
 * (measure all rects first, then write all attributes/styles) so panning and zooming avoid layout
 * thrashing. Group titles and blocker badges are obstacles; block names that cannot appear
 * without overlap are hidden and fall back to their centred type icon.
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
      el.removeAttribute('data-name-wrap')
      el.style.removeProperty('--low-zoom-font')
    }
    for (const el of blocks) {
      el.removeAttribute('data-name-hidden')
      el.removeAttribute('data-name-wrap')
      el.style.removeProperty('--low-zoom-font')
    }
    return
  }

  if (!Number.isFinite(zoom) || zoom <= 0) return

  // Pass 1: Read geometry and measure all candidate text without mutating the DOM.
  const surfaceRect = surface.getBoundingClientRect()
  const fontFamily = getComputedStyle(surface).fontFamily || 'system-ui, sans-serif'
  const measure = textWidthMeasurer(fontFamily, '600')
  const toScreen = (rect: DOMRect): LabelBox => ({
    x: rect.left - surfaceRect.left,
    y: rect.top - surfaceRect.top,
    w: rect.width,
    h: rect.height,
  })

  const groupWrites: Array<{ el: HTMLElement; fit: LowZoomFit }> = []
  const obstacles: LabelBox[] = []
  const screenNamePx = LOW_ZOOM_BLOCK_PX
  const canvasFontPx = Math.max(13, screenNamePx / zoom)
  const labelScreenH = Math.ceil(canvasFontPx * zoom * 1.05) + 2

  for (const el of groups) {
    const wrapper = el.parentElement
    if (!wrapper) continue
    const boxRect = wrapper.getBoundingClientRect()
    const width = Number.parseFloat(wrapper.style.width) || boxRect.width / zoom
    const height = Number.parseFloat(wrapper.style.height) || boxRect.height / zoom
    const nameEl = el.querySelector<HTMLElement>('.group__name')
    if (!nameEl) continue
    const parts = nameEl.querySelectorAll<HTMLElement>('.block__line')
    const rawName = parts.length > 0
      ? [...parts].map((part) => part.textContent ?? '').join(' ')
      : (nameEl.textContent ?? '')
    const fit = fitNameAtZoom(rawName, width, height, zoom, 'group', measure)
    groupWrites.push({ el, fit })
    if (fit.shown) {
      const textW = Math.min(width, fit.wrap ? width - GROUP_PAD_X : measure(rawName.trim(), fit.fontSizePx))
      const titleH = (fit.wrap ? 2 : 1) * fit.fontSizePx * LINE_HEIGHT_RATIO * zoom + 4
      const titleW = textW * zoom + 8
      obstacles.push({
        x: boxRect.left - surfaceRect.left,
        y: boxRect.top - surfaceRect.top - (4 * zoom) - titleH,
        w: titleW,
        h: titleH,
      })
    }
  }

  // Blocker badges stay visible at low zoom and must never be covered by a block name.
  for (const badge of surface.querySelectorAll<HTMLElement | SVGGElement>('.block__badge.is-blocking, .link__badge.is-blocking')) {
    const r = badge.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) obstacles.push(toScreen(r))
  }

  const blockCandidates: BlockNameCandidate[] = []
  const allBlockBoxes: Array<{ id: string; box: LabelBox }> = []
  const blockEls = new Map<string, HTMLElement>()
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
    const labelW = Math.ceil(measure(rawName, canvasFontPx) * zoom) + 12
    const label: LabelBox = {
      x: box.x + (box.w - labelW) / 2,
      y: box.y + (box.h - labelScreenH) / 2,
      w: labelW,
      h: labelScreenH,
    }
    blockEls.set(id, el)
    // Keep names fully inside the canvas frame; the block's box still guards neighbours.
    if (label.x < 4 || label.x + label.w > surfaceRect.width - 4 || label.y < 4 || label.y + label.h > surfaceRect.height - 4) {
      continue
    }
    blockCandidates.push({
      id,
      connections: connections.get(id) ?? 0,
      box,
      label,
    })
  }

  const shownBlockIds = selectVisibleBlockNames(blockCandidates, obstacles, 4, allBlockBoxes)

  // Pass 2: Write all DOM attributes and styles without further layout reads.
  for (const { el, fit } of groupWrites) {
    if (!fit.shown) {
      el.setAttribute('data-name-hidden', 'true')
      el.removeAttribute('data-name-wrap')
      el.style.removeProperty('--low-zoom-font')
    } else {
      el.removeAttribute('data-name-hidden')
      if (fit.wrap) el.setAttribute('data-name-wrap', 'true')
      else el.removeAttribute('data-name-wrap')
      el.style.setProperty('--low-zoom-font', `${fit.fontSizePx.toFixed(1)}px`)
    }
  }

  for (const [id, el] of blockEls) {
    el.removeAttribute('data-name-wrap')
    el.style.removeProperty('--low-zoom-font')
    if (shownBlockIds.has(id)) el.removeAttribute('data-name-hidden')
    else el.setAttribute('data-name-hidden', 'true')
  }
}
