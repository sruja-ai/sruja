import { useCallback, useEffect, useRef, useState } from 'react'
import { sheetRoomOf } from './overviewContextDrawing.ts'

/** Fit and automatic resizing use the same available space, independent of the SVG zoom. */
export function useContextSheet() {
  const sheet = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const measure = useCallback((seen: HTMLDivElement) => {
    const rect = seen.getBoundingClientRect()
    const style = getComputedStyle(seen)
    const next = sheetRoomOf({
      width: rect.width,
      height: rect.height,
      borderX: (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0),
      borderY: (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0),
      padX: (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0),
      padY: (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0),
      maxHeight: parseFloat(style.maxHeight),
      borderBox: style.boxSizing === 'border-box',
    })
    setRoom((prev) => (prev.width === next.width && prev.height === next.height ? prev : next))
    return next
  }, [])

  useEffect(() => {
    const seen = sheet.current
    if (!seen || typeof ResizeObserver !== 'function') return
    // A height-only window resize can change the vh limit without resizing a short sheet.
    const refresh = () => measure(seen)
    const watch = new ResizeObserver(refresh)
    watch.observe(seen)
    window.addEventListener('resize', refresh)
    return () => {
      window.removeEventListener('resize', refresh)
      watch.disconnect()
    }
  }, [measure])

  return { sheet, room, measureRoom: () => sheet.current ? measure(sheet.current) : room }
}
