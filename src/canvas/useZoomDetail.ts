import { useCallback, useEffect, useRef } from 'react'
import type { ReactFlowInstance } from '@xyflow/react'
import type { RefObject } from 'react'

type ZoomDetail = 'full' | 'low'
type Controller = ReturnType<typeof import('./floatingLabels.ts').createLowZoomController>

/**
 * Tracks zoom on the canvas element via `--zoom` and `data-zoom-detail` (with hysteresis at
 * 55%/62%) without re-rendering nodes. Loads label fitting and floating labels lazily on first
 * entry to low zoom, retrying only on the next entry if a load does not complete. Calls `onZoomedOut`
 * only when the threshold is crossed; it must keep its identity between renders.
 */
export function useZoomDetail(
  surface: RefObject<HTMLDivElement | null>,
  overlay: RefObject<HTMLDivElement | null>,
  flow: ReactFlowInstance,
  nodes: unknown,
  blockFocused: boolean,
  onZoomedOut: (zoomedOut: boolean) => void,
) {
  const detail = useRef<ZoomDetail>('full')
  const controller = useRef<Controller | null>(null)
  const loading = useRef(false)
  const loadFailed = useRef(false)
  const alive = useRef(true)
  const frame = useRef<number | null>(null)

  const ensureController = useCallback(() => {
    if (controller.current || loading.current || loadFailed.current) return controller.current
    loading.current = true
    void import('./floatingLabels.ts')
      .then((mod) => {
        loading.current = false
        if (!alive.current || controller.current) return
        const el = surface.current
        const layer = overlay.current
        if (!el || !layer) return
        controller.current = mod.createLowZoomController(el, layer, () => flow.getEdges())
        controller.current.update(detail.current, flow.getZoom(), true)
      })
      .catch(() => {
        loading.current = false
        loadFailed.current = true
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
      if (changed) onZoomedOut(next === 'low')
      if (next === 'low') {
        if (changed) loadFailed.current = false
        el.setAttribute('data-zoom-detail', 'low')
      } else {
        el.removeAttribute('data-zoom-detail')
      }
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
    [surface, flow, ensureController, onZoomedOut],
  )

  useEffect(() => {
    alive.current = true
    applyZoom(flow.getZoom(), true)
    return () => {
      alive.current = false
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
