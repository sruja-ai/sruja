import { X } from 'lucide-react'
import { useUi } from '../state/ui.ts'
import { MapPanel } from './MapPanel.tsx'
import { IconButton } from './IconButton.tsx'
import { pageStorage } from '../io/storage.ts'
import { useNoRoomForPanels } from '../state/layout.ts'
import { useRef, useState, type ReactNode } from 'react'
import { closeDiagrams, initial, key, max, min, savedWidth, sidebarWidth } from './diagramSidebarState.ts'

export function DiagramSidebar({ children }: { children: ReactNode }) {
  const overlay = useNoRoomForPanels()
  const [width, setWidth] = useState(savedWidth)
  const drag = useRef<{ x: number; width: number } | null>(null)
  function save(value: number) {
    const next = sidebarWidth(value)
    setWidth(next)
    try { pageStorage().setItem(key, String(next)) } catch { /* Still resize for this visit. */ }
  }
  return (
    <div className="diagram-sidebar" data-overlay={overlay} style={{ width }} onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.stopPropagation()
        closeDiagrams()
      }
    }}>
      <button type="button" className="diagram-sidebar__backdrop" aria-label="Dismiss diagrams" tabIndex={-1} onClick={closeDiagrams} />
      {children}
      <div className="diagram-sidebar__grip" role="separator" aria-orientation="vertical" aria-label="Diagrams width"
        tabIndex={0} aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
        onKeyDown={event => {
          const next = { ArrowLeft: width - 8, ArrowRight: width + 8, Home: min, End: max, Enter: initial }[event.key]
          if (next === undefined) return
          event.preventDefault()
          event.stopPropagation()
          save(next)
        }}
        onDoubleClick={() => save(initial)}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, width }
        }}
        onPointerMove={event => {
          if (drag.current) setWidth(sidebarWidth(drag.current.width + event.clientX - drag.current.x))
        }}
        onPointerUp={event => {
          if (drag.current) save(drag.current.width + event.clientX - drag.current.x)
          drag.current = null
        }}
        onLostPointerCapture={() => {
          if (drag.current) setWidth(drag.current.width)
          drag.current = null
        }}
      />
    </div>
  )
}

export function DiagramNavigation() {
  const open = useUi(state => state.paletteOpen)
  const overlay = useNoRoomForPanels()
  if (!open) return null
  return (
    <DiagramSidebar>
      <aside className="palette" aria-label="Diagrams">
        <header className="palette__header">
          <h2 className="panel-title">Diagrams</h2>
          {overlay && <IconButton label="Close diagrams" onClick={closeDiagrams}><X size={16} /></IconButton>}
        </header>
        <MapPanel />
      </aside>
    </DiagramSidebar>
  )
}
