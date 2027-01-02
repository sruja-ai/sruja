import { DeploymentReview, type DeploymentResult } from '../check/DeploymentReview.tsx'
import { X } from 'lucide-react'
import { Suspense, useCallback, useRef } from 'react'
import { focusNextFrame } from './focusNextFrame.ts'
import { lazyPart } from './lazyPart.ts'
import { useDiagramCounts } from '../state/systemReview.ts'
import { isNote } from '../model/notes.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { BlockForm } from './BlockForm.tsx'
import { ChallengePanel } from './ChallengePanel.tsx'
import { DiagramPage } from './DiagramPage.tsx'
import { Findings } from './Findings.tsx'
import { LinkForm } from './LinkForm.tsx'
import { NoteForm } from './NoteForm.tsx'
import { SharedForm } from './SharedForm.tsx'
import { useChallengeProgress } from './challengeProgress.ts'

const FlowsPanel = lazyPart(() => import('./FlowsPanel.tsx').then(part => ({ default: part.FlowsPanel })))
const ChangesPanel = lazyPart(() => import('./ChangesPanel.tsx').then(part => ({ default: part.ChangesPanel })))
const ReviewContext = lazyPart(() => import('./ReviewContext.tsx').then(part => ({ default: part.ReviewContext })))

/** The right-hand panel: the properties of what is selected, the challenge, the review questions, the layers and the scenarios. */
export function Inspector({ insideMenuShown = false, deploymentResult }: { insideMenuShown?: boolean; deploymentResult?: DeploymentResult } = {}) {
  const picked = useUi(state => state.selected.nodes.length + state.selected.edges.length > 0)
  const open = useUi((state) => state.panelOpen)
  const tab = useUi((state) => state.tab)
  const openQuestions = useDiagramCounts().questions
  const progress = useChallengeProgress()

  // The panel body leaves the DOM during chat. Its ref saves the offset on detach and restores it on return.
  const diagram = useDiagrams(state => state.id)
  const opener = useRef<HTMLElement | null>(null)
  const last = useRef<{ diagram: string; tab: typeof tab; top: number } | null>(null)
  const body = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const active = document.activeElement
    if (active instanceof HTMLElement && active.matches('.lens-switch button, #review-trigger, button[aria-label="Review panel"]')) opener.current = active
    const saved = last.current
    if (saved?.diagram === diagram && saved.tab === tab) el.scrollTop = saved.top
    return () => { last.current = { diagram, tab, top: el.scrollTop } }
  }, [diagram, tab])

  const closePanel = () => {
    useUi.getState().togglePanel()
    focusNextFrame(() => {
      if (opener.current?.isConnected) return opener.current
      return document.getElementById('review-trigger') ?? document.querySelector<HTMLElement>('button[aria-label="Review panel"]')
    })
  }
  const closeButton = (
    <button type="button" className="icon-button inspector__close" aria-label="Close review panel" title="Close" onClick={closePanel}>
      <X size={16} aria-hidden="true" />
    </button>
  )

  if (!open) return null
  if (tab === 'changes') {
    return (
      <aside className="inspector" aria-label="Details">
        <div className="inspector__head inspector__head--close-only">{closeButton}</div>
        <div ref={body} className="inspector__body quiet-scroll"><Suspense fallback="Opening changes…"><ChangesPanel /></Suspense></div>
      </aside>
    )
  }

  // A Challenge tab that is not drawn cannot be the one the panel is labelled by or shows as open: the review stands in for it.
  const shown = tab === 'challenge' && !progress ? 'review' : tab

  // The review stands first: it is the app's reason to exist. The layers live in the diagram's own
  // page, with nothing selected, where they belong to the drawing rather than to a thing on it.
  const rest: { id: 'challenge' | 'properties' | 'review' | 'context' | 'flows'; label: string; badge?: number }[] = [
    { id: 'review', label: 'Review', badge: openQuestions },
    { id: 'context', label: 'Context' },
    { id: 'properties', label: picked ? 'Properties' : 'Diagram settings' },
    { id: 'flows', label: 'Flows' },
  ]
  const tabs = progress ? [{ id: 'challenge' as const, label: 'Challenge', badge: progress.states.filter((state) => !state.met).length }, ...rest] : rest

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((item) => item.id === shown)
    if (index < 0) return
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else return
    event.preventDefault()
    const target = tabs[next]!
    useUi.getState().setTab(target.id)
    document.getElementById(`tab-${target.id}`)?.focus()
  }

  return (
    <aside className="inspector" aria-label="Details">
      {/* Escape from a finding clears the canvas highlight. Only the header dismisses Review. */}
      <div className="inspector__head" data-handles-escape={shown === 'review' || undefined}
        onKeyDown={event => {
          if (shown !== 'review' || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
          event.preventDefault()
          closePanel()
        }}>
        <div className="tabs quiet-scroll" role="tablist" aria-label="Details sections" onKeyDown={onKeyDown}>
          {tabs.map((item) => (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={shown === item.id}
              aria-controls="inspector-panel"
              tabIndex={shown === item.id ? 0 : -1}
              className={shown === item.id ? 'tab is-active' : 'tab'}
              onClick={() => useUi.getState().setTab(item.id)}
            >
              {item.label}
              {item.badge !== undefined && item.badge > 0 && <span className="tab__badge">{item.badge}</span>}
            </button>
          ))}
        </div>
        {closeButton}
      </div>
      <div ref={body} id="inspector-panel" className="inspector__body quiet-scroll" role="tabpanel" aria-labelledby={`tab-${shown}`}>
        {shown === 'challenge' ? (
          <ChallengePanel />
        ) : shown === 'review' ? (
          <>{deploymentResult && <DeploymentReview {...deploymentResult} />}<Findings /></>
        ) : shown === 'context' ? (
          <Suspense fallback="Opening context…"><ReviewContext /></Suspense>
        ) : shown === 'flows' ? (
          <Suspense fallback="Opening flows…"><FlowsPanel /></Suspense>
        ) : (
          <Properties insideMenuShown={insideMenuShown} />
        )}
      </div>
    </aside>
  )
}

function Properties({ insideMenuShown = false }: { insideMenuShown?: boolean } = {}) {
  const { nodes, edges } = useUi((state) => state.selected)

  const [onlyBlock] = nodes
  const [onlyLink] = edges
  // Each form starts afresh when another thing is selected, so nothing typed for one lands on the next.
  if (onlyBlock && nodes.length === 1 && edges.length === 0) {
    const thing = useDiagram.getState().model.nodes.find((node) => node.id === onlyBlock)
    return thing && isNote(thing) ? <NoteForm key={onlyBlock} id={onlyBlock} /> : <BlockForm key={onlyBlock} id={onlyBlock} insideMenuShown={insideMenuShown} />
  }
  if (onlyLink && edges.length === 1 && nodes.length === 0) return <LinkForm key={onlyLink} id={onlyLink} />
  if (nodes.length + edges.length > 1) return <SharedForm nodes={nodes} edges={edges} />
  return <DiagramPage />
}
