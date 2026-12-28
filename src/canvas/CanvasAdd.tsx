import { Plus } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { useRef } from 'react'
import { useT } from '../i18n/useT.ts'
import { useUi } from '../state/ui.ts'
import type { QuickAdd } from '../state/ui.ts'
import { centreOfView } from './focus.ts'
import './canvas-add.css'

export const CANVAS_ADD_BUTTON_ID = 'canvas-add-button'
const POPOVER_GAP = 8

// Tracks QuickAdd requests opened from this button by identity (no UI store edits or extra module, auto-GC on close).
// oxlint-disable-next-line react/only-export-components
export const canvasAddRequests = new WeakSet<QuickAdd>()

/**
 * A labelled Add button on the canvas while editing. Reuses QuickAdd with a blank query so every
 * available block type (including custom blocks) can be browsed, searched, placed at the visible
 * canvas center, or dragged onto the canvas.
 */
export function CanvasAdd() {
  const flow = useReactFlow()
  const t = useT()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const viewOnly = useUi((state) => state.viewOnly)
  const presenting = useUi((state) => state.presenting)
  const recording = useUi((state) => state.recording)
  const comparisonShown = useUi((state) => state.comparisonShown)
  const quickAdd = useUi((state) => state.quickAdd)

  if (viewOnly || presenting !== null || recording || comparisonShown !== null) return null

  const open = quickAdd !== null && canvasAddRequests.has(quickAdd)

  const toggle = () => {
    const ui = useUi.getState()
    if (ui.quickAdd !== null && canvasAddRequests.has(ui.quickAdd)) {
      canvasAddRequests.delete(ui.quickAdd)
      ui.setQuickAdd(null)
      return
    }
    const rect = buttonRef.current?.getBoundingClientRect()
    const request: QuickAdd = {
      x: rect ? rect.left : 16,
      y: rect ? rect.bottom + POPOVER_GAP : 64,
      query: '',
      placeAt: centreOfView(flow),
      preferFrame: true,
    }
    canvasAddRequests.add(request)
    ui.setQuickAdd(request)
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      id={CANVAS_ADD_BUTTON_ID}
      className={open ? 'canvas-add is-open' : 'canvas-add'}
      aria-label={t('canvasAdd.addBlock')}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? 'quick-add-dialog' : undefined}
      title={t('canvasAdd.addBlock')}
      onClick={toggle}
    >
      <Plus size={16} aria-hidden="true" />
      <span className="canvas-add__label">{t('canvasAdd.label')}</span>
    </button>
  )
}
