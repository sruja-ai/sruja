import { useCallback, useEffect, useRef } from 'react'
import type { ReactFlowInstance } from '@xyflow/react'
import type { RefObject } from 'react'
import { applyLowZoomLabels, nextZoomDetail, zoomMeasureBucket } from './zoomDetail.ts'
import type { ZoomDetail } from './zoomDetail.ts'

/**
 * Tracks the canvas zoom level on the container element via `--zoom` and `data-zoom-detail`
 * (with hysteresis) so nodes never re-render on every zoom step, and updates low-zoom name
 * visibility directly in the DOM.
 */
export function useZoomDetail(surface: RefObject<HTMLDivElement | null>, flow: ReactFlowInstance, nodes: unknown) {
  const detail = useRef<ZoomDetail>('full')
  const bucket = useRef(-1)
  const frame = useRef<number | null>(null)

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
      } else if (next === 'low' && nextBucket !== bucket.current && frame.current === null) {
        frame.current = requestAnimationFrame(() => {
          frame.current = null
          const current = surface.current
          if (!current) return
          const liveZoom = flow.getZoom()
          bucket.current = zoomMeasureBucket(liveZoom)
          applyLowZoomLabels(current, detail.current, liveZoom)
        })
      }
    },
    [surface, flow],
  )

  useEffect(() => {
    applyZoom(flow.getZoom(), true)
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    }
  }, [flow, applyZoom])

  useEffect(() => {
    const element = surface.current
    if (!element || detail.current !== 'low') return
    applyLowZoomLabels(element, 'low', flow.getZoom())
  }, [surface, nodes, flow])

  return applyZoom
}
