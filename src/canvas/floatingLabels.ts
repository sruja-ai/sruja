import { connectionBoxes, placeIdleLabels } from './idleLabels.ts'
import { STANDING_CONTROLS } from './chromeOverContent.ts'
import { boxHolds, boxesOverlap } from './labelBoxes.ts'
import { applyLowZoomLabels } from './zoomDetail.ts'
export { applyLowZoomLabels }

/*
 * Computes collision-free screen-space placements for floating block labels shown while zoomed
 * out: the focused block and its neighbours, plus any single block on hover or keyboard focus.
 */

export type ScreenRect = { x: number; y: number; w: number; h: number }

export type FloatingLabelTarget = {
  id: string
  text: string
  rect: ScreenRect
  labelW: number
  labelH: number
  primary: boolean
}

export type PlacedFloatingLabel = FloatingLabelTarget & {
  placed: ScreenRect
}

const LABEL_HEIGHT = 20
const SETTLE_MS = 160
const GAP = 4
const EDGE_MARGIN = 6
const EXTRA_STEPS = 4

function overlapArea(a: ScreenRect, b: ScreenRect): number {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return ox * oy
}

function clampToBounds(rect: ScreenRect, bounds: { w: number; h: number }): ScreenRect {
  const maxX = Math.max(EDGE_MARGIN, bounds.w - rect.w - EDGE_MARGIN)
  const maxY = Math.max(EDGE_MARGIN, bounds.h - rect.h - EDGE_MARGIN)
  return {
    x: Math.min(maxX, Math.max(EDGE_MARGIN, rect.x)),
    y: Math.min(maxY, Math.max(EDGE_MARGIN, rect.y)),
    w: rect.w,
    h: rect.h,
  }
}

function candidatePositions(target: FloatingLabelTarget, bounds: { w: number; h: number }): ScreenRect[] {
  const { rect, labelW, labelH } = target
  const centreX = rect.x + rect.w / 2 - labelW / 2
  const centreY = rect.y + rect.h / 2 - labelH / 2
  const raw: ScreenRect[] = [
    { x: centreX, y: rect.y - labelH - GAP, w: labelW, h: labelH },
    { x: centreX, y: rect.y + rect.h + GAP, w: labelW, h: labelH },
    { x: rect.x, y: rect.y - labelH - GAP, w: labelW, h: labelH },
    { x: rect.x + rect.w - labelW, y: rect.y - labelH - GAP, w: labelW, h: labelH },
    { x: rect.x, y: rect.y + rect.h + GAP, w: labelW, h: labelH },
    { x: rect.x + rect.w - labelW, y: rect.y + rect.h + GAP, w: labelW, h: labelH },
    { x: rect.x + rect.w + GAP, y: centreY, w: labelW, h: labelH },
    { x: rect.x - labelW - GAP, y: centreY, w: labelW, h: labelH },
  ]
  for (let step = 1; step <= EXTRA_STEPS; step++) {
    const offset = step * (labelH + GAP)
    raw.push({ x: centreX, y: rect.y - labelH - GAP - offset, w: labelW, h: labelH })
    raw.push({ x: centreX, y: rect.y + rect.h + GAP + offset, w: labelW, h: labelH })
  }
  return raw.map((candidate) => clampToBounds(candidate, bounds))
}

/**
 * Places each target label just above or below its box (falling back to sides or further vertical
 * offsets) while staying inside `bounds` and avoiding `obstacles` and earlier placed labels.
 */
export function placeFloatingLabels(
  targets: readonly FloatingLabelTarget[],
  obstacles: readonly ScreenRect[],
  bounds: { w: number; h: number },
): PlacedFloatingLabel[] {
  const ordered = [...targets].sort((a, b) => {
    if (a.primary !== b.primary) return a.primary ? -1 : 1
    if (Math.abs(a.rect.y - b.rect.y) > 4) return a.rect.y - b.rect.y
    return a.rect.x - b.rect.x
  })

  const placedLabels: ScreenRect[] = []
  const results: PlacedFloatingLabel[] = []

  for (const target of ordered) {
    const candidates = candidatePositions(target, bounds)
    let chosen: ScreenRect | null = null
    for (const candidate of candidates) {
      const hitsObstacle = obstacles.some((obs) => boxesOverlap(candidate, obs, 2))
      if (hitsObstacle) continue
      const hitsLabel = placedLabels.some((prev) => boxesOverlap(candidate, prev, 2))
      if (hitsLabel) continue
      chosen = candidate
      break
    }
    if (!chosen) {
      // Fallback on very tight viewports: pick the candidate with the smallest total overlap.
      let bestScore = Infinity
      chosen = candidates[0]!
      for (const candidate of candidates) {
        const score =
          obstacles.reduce((sum, obs) => sum + overlapArea(candidate, obs), 0) * 2 +
          placedLabels.reduce((sum, prev) => sum + overlapArea(candidate, prev), 0)
        if (score < bestScore) {
          bestScore = score
          chosen = candidate
        }
      }
    }
    placedLabels.push(chosen)
    results.push({ ...target, placed: chosen })
  }

  return results
}

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined

function measureLabelWidth(text: string, fontFamily: string): number {
  if (cachedMeasureCtx === undefined) {
    cachedMeasureCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  }
  const ctx = cachedMeasureCtx
  const width = ctx
    ? ((ctx.font = `600 12px ${fontFamily}`), ctx.measureText(text).width)
    : text.length * 6.8
  return Math.ceil(width) + 14
}

function readBlockName(block: HTMLElement): string {
  const nameEl = block.querySelector<HTMLElement>('.block__name')
  if (!nameEl) return ''
  // The lines inside the block may already have been shortened with an ellipsis.
  return (nameEl.dataset?.fullName ?? nameEl.textContent ?? '').trim()
}

export type FloatingLabelEdge = {
  id?: string
  source: string
  target: string
}

export type FloatingLabelState = {
  detail: 'full' | 'low'
  hoveredId: string | null
  keyFocusId: string | null
  edges?: readonly FloatingLabelEdge[]
  /** Automatic labels wait for the view to settle after panning or zooming. */
  showIdleNames?: boolean
}

/**
 * Updates the screen-space floating label overlay directly in the DOM so hover, keyboard focus,
 * pan, zoom, and single-block focus stay responsive without re-rendering nodes.
 */
export function syncFloatingLabels(
  surface: HTMLElement,
  overlay: HTMLElement,
  state: FloatingLabelState,
): void {
  if (state.detail !== 'low') {
    if (overlay.childElementCount > 0) overlay.replaceChildren()
    return
  }

  const surfaceRect = surface.getBoundingClientRect()
  const bounds = { w: surfaceRect.width, h: surfaceRect.height }
  const blockFocused = surface.hasAttribute('data-block-focus')
  const candidateNodes = new Set<HTMLElement>()
  const edgeEndpointIds = new Set<string>()

  const selectedNodes = surface.querySelectorAll<HTMLElement>('.react-flow__node.selected')
  for (const el of selectedNodes) {
    candidateNodes.add(el)
  }
  if (blockFocused) {
    for (const el of surface.querySelectorAll<HTMLElement>('.react-flow__node.is-focus-neighbour')) {
      candidateNodes.add(el)
    }
  }
  // When a single connection is selected (such as a review jump to a call), keep its hidden-name
  // endpoint blocks labelled so the highlighted arrow does not connect anonymous icons.
  const selectedEdges = surface.querySelectorAll<HTMLElement | SVGElement>('.react-flow__edge.selected[data-id]')
  if (state.edges && selectedEdges.length === 1) {
    const edgeId = selectedEdges[0]?.getAttribute('data-id')
    const match = edgeId ? state.edges.find((edge) => edge.id === edgeId) : undefined
    if (match) {
      for (const nodeId of [match.source, match.target]) {
        const el = surface.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`)
        if (el) {
          candidateNodes.add(el)
          edgeEndpointIds.add(nodeId)
        }
      }
    }
  }
  for (const id of [state.hoveredId, state.keyFocusId]) {
    if (!id) continue
    const el = surface.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)
    if (el) candidateNodes.add(el)
  }

  // Selected blocks and connections keep their focused view. Hover and keyboard labels take priority.
  const showIdleNames = state.showIdleNames !== false && !blockFocused && selectedNodes.length === 0 && selectedEdges.length === 0
    && !surface.classList?.contains('canvas--presenting') && !surface.classList?.contains('canvas--recording')

  if (candidateNodes.size === 0 && !showIdleNames) {
    if (overlay.childElementCount > 0) overlay.replaceChildren()
    return
  }

  const fontFamily = getComputedStyle(surface).fontFamily || 'system-ui, sans-serif'
  const obstacles: ScreenRect[] = []
  const targets: FloatingLabelTarget[] = []

  const rectOf = (el: Element): ScreenRect => {
    const r = el.getBoundingClientRect()
    return { x: r.left - surfaceRect.left, y: r.top - surfaceRect.top, w: r.width, h: r.height }
  }
  const addObstacles = (selector: string) => {
    for (const el of surface.querySelectorAll(selector)) {
      const box = rectOf(el)
      // A horizontal or vertical path has one zero dimension.
      if (box.w || box.h) obstacles.push(box)
    }
  }
  addObstacles('.group:not([data-name-hidden="true"]) .group__title')
  addObstacles('.opens-marker, .block__badge.is-blocking, .link__badge.is-blocking, .link__decision-marker.is-violated')
  const idle: FloatingLabelTarget[] = []
  const viewport = { x: 0, y: 0, ...bounds }
  // A requested label must see the same obstacles during movement and after the view settles.
  for (const block of surface.querySelectorAll<HTMLElement>('.react-flow__node > .block')) {
    const node = block.parentElement
    if (!node || candidateNodes.has(node)) continue
    const rect = rectOf(node)
    if (rect.w <= 0 || rect.h <= 0) continue
    obstacles.push(rect)
    if (!showIdleNames || !block.hasAttribute('data-name-hidden') || !boxHolds(viewport, rect)) continue
    const id = node.getAttribute('data-id')
    const text = readBlockName(block)
    if (!id || !text) continue
    idle.push({ id, text, rect, labelW: measureLabelWidth(text, fontFamily), labelH: LABEL_HEIGHT, primary: false })
  }

  for (const nodeEl of candidateNodes) {
    const block = nodeEl.querySelector<HTMLElement>(':scope > .block')
    if (!block) continue
    const rect = rectOf(nodeEl)
    obstacles.push(rect)
    if (!block.hasAttribute('data-name-hidden')) continue
    const id = nodeEl.getAttribute('data-id') ?? ''
    const text = readBlockName(block)
    if (!id || !text) continue
    const labelW = Math.min(bounds.w - EDGE_MARGIN * 2, measureLabelWidth(text, fontFamily))
    targets.push({
      id,
      text,
      rect,
      labelW,
      labelH: LABEL_HEIGHT,
      primary: nodeEl.classList.contains('selected') || edgeEndpointIds.has(id) || id === state.hoveredId || id === state.keyFocusId,
    })
  }

  if (targets.length || idle.length) {
    addObstacles('.react-flow__panel, .legend, .note, ' + STANDING_CONTROLS)
    const paths = surface.querySelectorAll<SVGPathElement>('.react-flow__edge-path')
    const matrix = paths[0]?.getScreenCTM()
    if (matrix) {
      for (const path of paths) {
        const d = path.getAttribute('d')
        if (d) obstacles.push(...connectionBoxes(d, matrix.a, matrix.e - surfaceRect.left, matrix.f - surfaceRect.top))
      }
    }
  }
  const placed = placeFloatingLabels(targets, obstacles, bounds)
  if (idle.length) {
    const groups = Array.from(surface.querySelectorAll('.react-flow__node > .group'), rectOf)
    for (const item of placed) obstacles.push(item.placed)
    const frame = { x: EDGE_MARGIN, y: EDGE_MARGIN, w: bounds.w - 2 * EDGE_MARGIN, h: bounds.h - 2 * EDGE_MARGIN }
    placed.push(...placeIdleLabels(idle, obstacles, groups, frame))
  }
  if (placed.length === 0) {
    if (overlay.childElementCount > 0) overlay.replaceChildren()
    return
  }

  const fragment = document.createDocumentFragment()
  for (const item of placed) {
    const pill = document.createElement('div')
    pill.className = `zoom-floating-label${item.primary ? ' is-primary' : ''}`
    pill.setAttribute('data-for', item.id)
    pill.textContent = item.text
    pill.style.left = `${Math.round(item.placed.x)}px`
    pill.style.top = `${Math.round(item.placed.y)}px`
    pill.style.maxWidth = `${Math.round(item.placed.w)}px`
    fragment.appendChild(pill)
  }
  overlay.replaceChildren(fragment)
}

function blockIdFromTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  const node = target.closest<HTMLElement>('.react-flow__node[data-id]')
  return node && node.querySelector(':scope > .block') ? node.getAttribute('data-id') : null
}

/**
 * Attaches hover, keyboard focus, and label-repositioning logic to the canvas once low zoom has
 * been entered. Kept in this lazy chunk so it adds nothing to the startup entry bundle.
 */
export function createLowZoomController(
  surface: HTMLElement,
  overlay: HTMLElement,
  getEdges: () => readonly FloatingLabelEdge[],
) {
  let detail: 'full' | 'low' = 'full'
  let bucket = -1
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let hoveredId: string | null = blockIdFromTarget(surface.querySelector('.react-flow__node[data-id]:hover'))
  const active = document.activeElement
  let keyFocusId: string | null = active && surface.contains(active) ? blockIdFromTarget(active) : null

  const connectionCounts = () => {
    const counts = new Map<string, number>()
    for (const edge of getEdges()) {
      counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1)
      counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1)
    }
    return counts
  }

  const sync = () => syncFloatingLabels(surface, overlay, { detail, hoveredId, keyFocusId, edges: getEdges(), showIdleNames: settleTimer === null })

  const onPointerOver = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    const id = blockIdFromTarget(event.target)
    if (id === hoveredId) return
    hoveredId = id
    sync()
  }
  const onPointerOut = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    const next = blockIdFromTarget(event.relatedTarget)
    if (next === hoveredId) return
    hoveredId = next
    sync()
  }
  const onFocusIn = (event: FocusEvent) => {
    const id = blockIdFromTarget(event.target)
    if (id === keyFocusId) return
    keyFocusId = id
    sync()
  }
  const onFocusOut = (event: FocusEvent) => {
    const next = blockIdFromTarget(event.relatedTarget)
    if (next === keyFocusId) return
    keyFocusId = next
    sync()
  }

  surface.addEventListener('pointerover', onPointerOver)
  surface.addEventListener('pointerout', onPointerOut)
  surface.addEventListener('focusin', onFocusIn)
  surface.addEventListener('focusout', onFocusOut)

  return {
    update(nextDetail: 'full' | 'low', zoom: number, forceMeasure: boolean) {
      detail = nextDetail
      // Avoid measuring the whole scene on each frame of a pan or pinch.
      if (settleTimer !== null) clearTimeout(settleTimer)
      settleTimer = detail === 'low' ? setTimeout(() => {
        settleTimer = null
        sync()
      }, SETTLE_MS) : null
      const nextBucket = Math.round(zoom * 50)
      if (forceMeasure || (nextDetail === 'low' && nextBucket !== bucket)) {
        bucket = nextBucket
        applyLowZoomLabels(surface, nextDetail, zoom, nextDetail === 'low' ? connectionCounts() : undefined)
      }
      sync()
    },
    sync,
    dispose() {
      surface.removeEventListener('pointerover', onPointerOver)
      surface.removeEventListener('pointerout', onPointerOut)
      surface.removeEventListener('focusin', onFocusIn)
      surface.removeEventListener('focusout', onFocusOut)
      if (settleTimer !== null) clearTimeout(settleTimer)
      settleTimer = null
      if (overlay.childElementCount > 0) overlay.replaceChildren()
    },
  }
}
