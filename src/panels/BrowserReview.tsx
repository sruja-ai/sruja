import { useSyncExternalStore } from 'react'
import { webReview } from '../io/webReview.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

type BrowserTools = { registerTool: (tool: ReturnType<typeof webReview>[number], options: { signal: AbortSignal }) => Promise<void> }
const listeners = new Set<() => void>()
const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}
let active: AbortController | null = null
function change(next: AbortController | null) {
  active = next
  for (const notify of listeners) notify()
}

async function toggle() {
  if (active) {
    active.abort()
    return
  }
  const api = (document as Document & { modelContext?: BrowserTools }).modelContext
  if (!api || !window.confirm('Allow browser agents to read this diagram’s graph, IDs, names, labels, questions, blocking findings and policy details (including owners and evidence requirements), and preview patches? This may expose sensitive text. Access ends on edit, diagram change or reload. Stop anytime in More.')) return
  const controller = new AbortController()
  const { signal } = controller
  const model = useDiagram.getState().model
  const id = useDiagrams.getState().id
  const current = () => !signal.aborted && useDiagrams.getState().id === id && useDiagram.getState().model === model
  const expire = () => { if (!current()) controller.abort() }
  const offModel = useDiagram.subscribe(expire)
  const offDiagram = useDiagrams.subscribe(expire)
  window.addEventListener('pagehide', () => controller.abort(), { signal })
  signal.addEventListener('abort', () => {
    offModel()
    offDiagram()
    change(null)
  }, { once: true })
  change(controller)
  try {
    await Promise.all(webReview(model, current).map(tool => api.registerTool(tool, { signal })))
  } catch {
    if (signal.aborted) return
    controller.abort()
    useUi.getState().toast('error', 'Browser review tools could not start. Access is off.')
  }
}

export function BrowserReview() {
  const enabled = useSyncExternalStore(subscribe, () => active !== null, () => false)
  return (
    <li>
      <button className="more__row" type="button" onClick={() => void toggle()}>
        <span className="more__text">
          <span className="menu__label">{enabled ? 'Stop browser agent review' : 'Allow browser agent review…'}</span>
          <span className="menu__hint">WebMCP · Read and preview only for this diagram</span>
        </span>
      </button>
    </li>
  )
}
