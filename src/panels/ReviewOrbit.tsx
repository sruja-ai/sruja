import { createRoot } from 'react-dom/client'
import { Viewer } from './OrbitViewer.tsx'
import type { Model } from '../model/types.ts'
import { reviewScene } from '../io/reviewOrbit.ts'

// The caller has already verified the exact link instance and version. Only
// render the fetched copy, even if the active editor changes while loading.
export function showOrbit(model: Model, version: number, current: () => boolean) {
  const scene = reviewScene(model)
  if (!scene) return false
  const dialog = document.createElement('dialog')
  dialog.className = 'review-orbit'
  dialog.setAttribute('aria-label', '3D overview')
  document.body.append(dialog)
  const root = createRoot(dialog)
  const close = () => dialog.close()
  const timer = window.setInterval(() => { if (!current()) close() }, 250)
  window.addEventListener('hashchange', close)
  window.addEventListener('pagehide', close)
  dialog.addEventListener('close', () => {
    window.clearInterval(timer)
    window.removeEventListener('hashchange', close)
    window.removeEventListener('pagehide', close)
    root.unmount()
    dialog.remove()
  }, { once: true })
  root.render(<Viewer scene={scene} version={version} close={close} />)
  dialog.showModal()
  return true
}
