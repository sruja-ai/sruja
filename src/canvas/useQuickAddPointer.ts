import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject, DragEvent, MouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { PaletteEntry } from '../packs/types.ts'
import { useUi } from '../state/ui.ts'

/** Pointer focus, drag feedback and draft transfer for both Quick Add catalogues. */
export function useQuickAddPointer(joinsId: string | undefined, draft: string, setActive: (index: number) => void, close: () => void) {
  const dragFrame = useRef<number | null>(null)
  const lastPointer = useRef<{ x: number; y: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    return () => {
      if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current)
    }
  }, [])

  const carryName = (event: DragEvent) => {
    if (draft) event.dataTransfer.setData('application/x-sruja-block-name', draft)
  }

  const onDragStart = (event: DragEvent<HTMLLIElement>, entry: PaletteEntry) => {
    if (joinsId) {
      event.preventDefault()
      return
    }
    event.dataTransfer.setData('application/reactflow', entry.type)
    event.dataTransfer.effectAllowed = 'move'
    useUi.getState().setDragging(entry.type)
    if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current)
    dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = null
      setDragging(true)
    })
  }

  const onDragEnd = (event: DragEvent<HTMLLIElement>, entry: PaletteEntry) => {
    if (dragFrame.current !== null) {
      cancelAnimationFrame(dragFrame.current)
      dragFrame.current = null
    }
    setDragging(false)
    useUi.getState().setDragging(null)
    if (event.dataTransfer?.dropEffect && event.dataTransfer.dropEffect !== 'none') {
      useUi.getState().noteUsed(entry.type)
      close()
    } else {
      // The press that began the drag took the focus from the search box.
      document.getElementById('quick-add-search')?.focus()
    }
  }

  // Options cannot take focus, so a press would move it to the canvas, where arrows and Enter edit the
  // selected block. A draggable option needs the default to start its drag; onDragEnd restores focus there.
  const onListMouseDown = (event: MouseEvent<HTMLUListElement>) => {
    if (joinsId) event.preventDefault()
  }

  // Browsers also fire pointer events when the list scrolls under a still pointer. Only real movement
  // may change the active option, or scrolling with the arrow keys would select the wrong one.
  const onOptionPointerMove = (event: ReactPointerEvent<HTMLLIElement>, index: number) => {
    const { clientX: x, clientY: y } = event
    const last = lastPointer.current
    lastPointer.current = { x, y }
    if (last && (last.x !== x || last.y !== y)) setActive(index)
  }

  const onPaletteDragState = (activeDrag: boolean) => {
    if (dragFrame.current !== null) {
      cancelAnimationFrame(dragFrame.current)
      dragFrame.current = null
    }
    if (activeDrag) {
      dragFrame.current = requestAnimationFrame(() => {
        dragFrame.current = null
        setDragging(true)
      })
    } else {
      setDragging(false)
    }
  }

  return { dragging, carryName, onDragStart, onDragEnd, onListMouseDown, onOptionPointerMove, onPaletteDragState }
}

/** Keep the popup inside the viewport when suggestions or the full catalogue load. */
export function usePopupHeight(root: RefObject<HTMLDivElement | null>, mode: 'name' | 'browse' | null, setHeight: (height: number) => void) {
  useLayoutEffect(() => {
    // Browse and name each mount their own element, so switching between them must reattach.
    const box = root.current
    if (!mode || !box) return
    const observer = new ResizeObserver(() => setHeight(box.offsetHeight))
    observer.observe(box)
    return () => observer.disconnect()
  }, [mode, root, setHeight])
}
