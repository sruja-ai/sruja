import { useCallback, useEffect, useRef } from 'react'
import type { ReactFlowInstance } from '@xyflow/react'
import type { RefObject } from 'react'
import { syncFloatingLabels } from './floatingLabels.ts'
import { applyLowZoomLabels, nextZoomDetail, zoomMeasureBucket } from './zoomDetail.ts'
import type { ZoomDetail } from './zoomDetail.ts'

function blockIdFromTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  const node = target.closest<HTMLElement>('.react-flow__node[data-id]')
  if (!node || !node.querySelector(':scope > .block')) return null
  return node.getAttribute('data-id')
}

/**
 * Tracks the canvas zoom level on the container element via `--zoom` and `data-zoom-detail`
 * (with hysteresis) so nodes never re-render on every zoom step, updates low-zoom name/icon
 * visibility, and positions floating labels for focused, hovered, and keyboard-focused blocks.
 */
export function useZoomDetail(
  surface: RefObject<HTMLDivElement | null>,
  overlay: RefObject<HTMLDivElement | null>,
  flow: ReactFlowInstance,
  nodes: unknown,
  blockFocused: boolean,
) {
  const detail = useRef<ZoomDetail>('full')
  const bucket = useRef(-1)
  const frame = useRef<number | null>(null)
  const hoveredId = useRef<string | null>(null)
  const keyFocusId = useRef<string | null>(null)

  const syncLabels = useCallback(() => {
    const element = surface.current
    const layer = overlay.current
    if (!element || !layer) return
    syncFloatingLabels(element, layer, {
      detail: detail.current,
      hoveredId: hoveredId.current,
      keyFocusId: keyFocusId.current,
    })
  }, [surface, overlay])

  const applyZoom = useCallback(
    (zoom: number, forceMeasure = false) => {
      const element = surface.current
      if (!element) return
      element.style.setProperty('--zoom', zoom.toFixed(4))
      const next = nextZoomDetail(detail.current, zoom)
      const changed = next !== detail.current
      detail.current = next
      if (next === 'low') element.setAttribute('data-zoom-detail', 'low')
      else element.removeAttribute('data-zoom-detail')
      const nextBucket = zoomMeasureBucket(zoom)
      if (changed || forceMeasure) {
        if (frame.current !== null) {
          cancelAnimationFrame(frame.current)
          frame.current = null
        }
        bucket.current = nextBucket
        applyLowZoomLabels(element, next, zoom)
        syncLabels()
      } else if (next === 'low' && frame.current === null) {
        frame.current = requestAnimationFrame(() => {
          frame.current = null
          const current = surface.current
          if (!current) return
          const liveZoom = flow.getZoom()
          const liveBucket = zoomMeasureBucket(liveZoom)
          if (liveBucket !== bucket.current) {
            bucket.current = liveBucket
            applyLowZoomLabels(current, detail.current, liveZoom)
          }
          syncLabels()
        })
      }
    },
    [surface, flow, syncLabels],
  )

  useEffect(() => {
    applyZoom(flow.getZoom(), true)
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    }
  }, [flow, applyZoom])

  useEffect(() => {
    const element = surface.current
    if (!element) return
    if (detail.current === 'low') applyLowZoomLabels(element, 'low', flow.getZoom())
    // Wait one frame so React Flow commits selection/focus classes before measuring rects.
    const id = requestAnimationFrame(syncLabels)
    return () => cancelAnimationFrame(id)
  }, [surface, nodes, blockFocused, flow, syncLabels])

  useEffect(() => {
    const element = surface.current
    if (!element) return
    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const id = blockIdFromTarget(event.target)
      if (id === hoveredId.current) return
      hoveredId.current = id
      syncLabels()
    }
    const onPointerOut = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const nextId = blockIdFromTarget(event.relatedTarget)
      if (nextId === hoveredId.current) return
      hoveredId.current = nextId
      syncLabels()
    }
    const onFocusIn = (event: FocusEvent) => {
      const id = blockIdFromTarget(event.target)
      if (id === keyFocusId.current) return
      keyFocusId.current = id
      syncLabels()
    }
    const onFocusOut = (event: FocusEvent) => {
      const nextId = blockIdFromTarget(event.relatedTarget)
      if (nextId === keyFocusId.current) return
      keyFocusId.current = nextId
      syncLabels()
    }
    element.addEventListener('pointerover', onPointerOver)
    element.addEventListener('pointerout', onPointerOut)
    element.addEventListener('focusin', onFocusIn)
    element.addEventListener('focusout', onFocusOut)
    return () => {
      element.removeEventListener('pointerover', onPointerOver)
      element.removeEventListener('pointerout', onPointerOut)
      element.removeEventListener('focusin', onFocusIn)
      element.removeEventListener('focusout', onFocusOut)
    }
  }, [surface, syncLabels])

  return applyZoom
}
