import { tabStorage } from './storage.ts'

// Only panel position belongs on the startup path. Chat content loads lazily.
const key = 'sruja.drawing.panel.v1'
export type Panel = 'visible' | 'minimized'

export function resumePanel(id: string): Panel | undefined {
  try {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (navigation?.type !== 'reload') return
    const saved = JSON.parse(tabStorage()?.getItem(key) ?? 'null')
    if (saved?.id === id && (saved.panel === 'visible' || saved.panel === 'minimized')) return saved.panel
  } catch { /* Browsers can block tab storage. */ }
}

export function rememberPanel(id: string, panel?: Panel) {
  try {
    if (panel) tabStorage()?.setItem(key, JSON.stringify({ id, panel }))
    else tabStorage()?.removeItem(key)
  } catch { /* Keep the conversation usable in memory. */ }
}
