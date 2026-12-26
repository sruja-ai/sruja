import { useCallback, useEffect, useRef } from 'react'
import type { ReactFlowInstance } from '@xyflow/react'
import type { RefObject } from 'react'

type ZoomDetail = 'full' | 'low'
type Controller = ReturnType<typeof import('./floatingLabels.ts').createLowZoomController>

/**
 * Tracks zoom on the canvas element via `--zoom` and `data-zoom-detail` (with hysteresis at
 * 55%/62%) without re-rendering nodes. Loads label fitting and floating labels lazily on first
 * entry to low zoom so the startup bundle stays small.
 */
export function useZoomDetail(
  surface: RefObject<HTMLDivElement | null>,
  overlay: RefObject<HTMLDivElement | null>,
  flow: ReactFlowInstance,
  nodes: unknown,
  blockFocused: boolean,
) {
  const detail = useRef<ZoomDetail>('full')
  const controller = useRef<Controller | null>(null)
  const loading = useRef(false)
  const frame = useRef<number | null>(null)

  const ensureController = useCallback(() => {
    if (controller.current || loading.current) return controller.current
    loading.current = true
    void import('./floatingLabels.ts').then((mod) => {
      const el = surface.current
      const layer = overlay.current
      if (!el || !layer) return
      controller.current = mod.createLowZoomController(el, layer)
      controller.current.update(detail.current, flow.getZoom(), true)
    })
    return null
  }, [surface, overlay, flow])

  const applyZoom = useCallback(
    (zoom: number, forceMeasure = false) => {
      const el = surface.current
      if (!el) return
      el.style.setProperty('--zoom', zoom.toFixed(4))
      const next: ZoomDetail = detail.current === 'full' ? (zoom < 0.55 ? 'low' : 'full') : (zoom >= 0.62 ? 'full' : 'low')
      const changed = next !== detail.current
      detail.current = next
      if (next === 'low') el.setAttribute('data-zoom-detail', 'low')
      else el.removeAttribute('data-zoom-detail')
      const ctrl = next === 'low' ? ensureController() : controller.current
      if (!ctrl) return
      if (changed || forceMeasure) {
        if (frame.current !== null) cancelAnimationFrame(frame.current)
        frame.current = null
        ctrl.update(next, zoom, true)
      } else if (next === 'low' && frame.current === null) {
        frame.current = requestAnimationFrame(() => {
          frame.current = null
          controller.current?.update(detail.current, flow.getZoom(), false)
        })
      }
    },
    [surface, flow, ensureController],
  )

  useEffect(() => {
    applyZoom(flow.getZoom(), true)
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      controller.current?.dispose()
      controller.current = null
      loading.current = false
    }
  }, [flow, applyZoom])

  useEffect(() => {
    if (detail.current === 'low') ensureController()?.update('low', flow.getZoom(), true)
    const id = requestAnimationFrame(() => controller.current?.sync())
    return () => cancelAnimationFrame(id)
  }, [nodes, blockFocused, flow, ensureController])

  return applyZoom
}
