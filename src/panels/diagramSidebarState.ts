import { pageStorage } from '../io/storage.ts'
import { useUi } from '../state/ui.ts'

export const key = 'sruja:diagram-width'
export const min = 240
export const max = 360
export const initial = 264

export function sidebarWidth(value: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : initial
}

export function savedWidth() {
  try {
    const raw = pageStorage().getItem(key)
    return raw ? sidebarWidth(Number(raw)) : initial
  } catch { return initial }
}

export function closeDiagrams() {
  const ui = useUi.getState()
  if (ui.paletteOpen) ui.togglePalette()
  // Focus only moves when closing the sidebar left it nowhere: a dialog opened within this frame keeps its own.
  requestAnimationFrame(() => {
    if (document.activeElement === null || document.activeElement === document.body) document.getElementById('diagrams-toggle')?.focus()
  })
}

// Strip only a complete parent name followed by a separator. Keep stored names intact.
export function diagramLabel(name: string, parent?: string): string {
  if (!parent || !name.startsWith(parent)) return name
  const rest = name.slice(parent.length)
  const shorter = rest.replace(/^\s*[,/:–—-]\s*/, '')
  return shorter && rest !== shorter ? shorter : name
}
