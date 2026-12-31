import { tabStorage } from './storage.ts'

// Only panel position belongs on the startup path. Chat content loads lazily.
const key = 'sruja.drawing.panel.v1'
export type Panel = 'visible' | 'minimized'

export function resumePanel(id: string, search: string): Panel | undefined {
  try {
    // Embedded browsers can reload by navigating to the editor again.
    // Only a plain editor address or the same local diagram may resume chat.
    const params = new URLSearchParams(search)
    if (search && (params.get('diagram') !== id || [...params.keys()].some(k => k !== 'diagram' && k !== 'system'))) return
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
