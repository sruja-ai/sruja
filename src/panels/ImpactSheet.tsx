import { useMemo, useState } from 'react'
import { GitBranch, Waypoints } from 'lucide-react'
import { impactOf } from '../io/impact.ts'
import { journeysUsing } from '../model/journeysUsing.ts'
import { diagramsKeptWithLive, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { MissingDiagrams, PathGroup } from './ImpactPaths.tsx'

/*
 * Change impact (roadmap #170), for the block asked about: who depends on it and what it leans on,
 * each with the path behind the answer and the words for how it reaches — a call that waits is not
 * queued work — and the teams beneath. Nothing is predicted: the paths say how a change could travel.
 */

export function ImpactSheet() {
  const asked = useUi((state) => state.impact)
  const model = useDiagram((state) => state.model)
  const openId = useDiagrams((state) => state.id)
  const [showingDependencies, setShowingDependencies] = useState(false)
  const result = useMemo(
    () => (asked === null ? null : impactOf(diagramsKeptWithLive(openId, model), openId, asked.blockId)),
    [asked, openId, model],
  )

  if (asked === null || result === null) return null
  const name = model.nodes.find((node) => node.id === asked.blockId)?.name ?? asked.blockId
  const journeys = journeysUsing(model, asked.blockId)
  const close = () => useUi.getState().setImpact(null)
  const paths = showingDependencies ? result.dependencies : result.dependents
  const end = showingDependencies ? 'dependency' : 'dependent'
  const direct = paths.filter((path) => path.steps.length === 1)
  const indirect = paths.filter((path) => path.steps.length > 1)

  return (
    <Dialog title="Change impact" onClose={close} wide>
      <p className="impact__lead">
        See what depends on <strong>{name}</strong> and what it leans on. The diagram shows possible effects of a change or outage.
      </p>
      {journeys.length > 0 && (
        <section className="impact__group" aria-label="Journeys that use it">
          <h3 className="impact__heading">Journeys that use it ({journeys.length})</h3>
          <ul className="impact__paths">
            {journeys.map((journey) => (
              <li key={journey.flowId} className="impact__path">
                <details className="dialog__details">
                  <summary>{journey.name} · {journey.steps.length} {journey.steps.length === 1 ? 'step' : 'steps'}</summary>
                  {journey.steps.map((step) => (
                    <span key={step.number} className="impact__reach">
                      Step {step.number}: {step.caption}
                    </span>
                  ))}
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="impact__toggle">
        <button type="button" className={showingDependencies ? 'button' : 'button is-active'} onClick={() => setShowingDependencies(false)}>
          <Waypoints size={14} aria-hidden="true" />
          Who depends on it
        </button>
        <button type="button" className={showingDependencies ? 'button is-active' : 'button'} onClick={() => setShowingDependencies(true)}>
          <GitBranch size={14} aria-hidden="true" />
          What it leans on
        </button>
      </div>
      {paths.length === 0 && <p className="impact__empty">Nothing in this drawing {showingDependencies ? 'reaches what it leans on yet.' : 'depends on it yet.'}</p>}
      {direct.length > 0 && (
        <PathGroup title={showingDependencies ? 'Reaches directly' : 'Depends on it directly'} paths={direct} target={name} end={end} onOpen={close} />
      )}
      {indirect.length > 0 && (
        <PathGroup title={showingDependencies ? 'Reaches through other blocks' : 'Depends on it through other blocks'} paths={indirect} target={name} end={end} onOpen={close} />
      )}
      <MissingDiagrams missing={result.missing} />
      {result.views.length > 0 && (
        <section className="impact__views" aria-label="Views to look at">
          <h3 className="impact__heading">Views to look at</h3>
          <ul className="impact__paths">
            {result.views.map((view) => (
              <li key={view.diagramId}>
                <button
                  type="button"
                  className="impact__open link-button"
                  onClick={() => {
                    useUi.getState().setImpact(null)
                    void useDiagrams.getState().open(view.diagramId)
                  }}
                >
                  {view.label}
                </button>
                <span className="impact__reach"> from {view.from}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {result.cycles.length > 0 && (
        <p className="impact__cycles" role="status">
          These blocks call each other round: {result.cycles.map((ring) => ring.join(' → ')).join('; ')}.
        </p>
      )}
    </Dialog>
  )
}
