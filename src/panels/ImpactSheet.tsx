import { useMemo, useState } from 'react'
import { GitBranch, Waypoints } from 'lucide-react'
import { aboutValueOf, resolveAbout } from '../model/about.ts'
import { impactOf } from '../io/impact.ts'
import type { EdgeKind, ImpactPath } from '../io/impact.ts'
import { diagramsKeptWithLive, useDiagrams } from '../state/diagrams.ts'
import { openSearchHit } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/*
 * Change impact (roadmap #170), for the block asked about: who depends on it and what it leans on,
 * each with the path behind the answer and the words for how it reaches — a call that waits is not
 * queued work — and the teams beneath. Nothing is predicted: the paths say how a change could travel.
 */

/** The words a connection kind reads as, in the order a path says them. */
const KIND_WORDS: Record<EdgeKind, string> = {
  sync: 'waits for an answer',
  async: 'asks without waiting',
  event: 'sends word of',
  queued: 'hands work over by queue',
  read: 'reads from',
  write: 'writes to',
  'read-write': 'reads and writes',
  stream: 'streams to',
  uses: 'is used through',
  implements: 'is the working of',
  depends: 'is a part of the working of',
  unclear: 'is joined to, unnamed how',
}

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
  const close = () => useUi.getState().setImpact(null)
  const paths = showingDependencies ? result.dependencies : result.dependents
  const direct = paths.filter((path) => path.steps.length === 1)
  const indirect = paths.filter((path) => path.steps.length > 1)

  return (
    <Dialog title="Change impact" onClose={close} wide>
      <p className="impact__lead">
        If <strong>{name}</strong> changes, what could feel it, and what it leans on. The paths say how a change could travel — they do not say one will.
      </p>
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
        <PathGroup title={showingDependencies ? 'Reaches directly' : 'Depends on it directly'} paths={direct} startName={name} />
      )}
      {indirect.length > 0 && (
        <PathGroup title={showingDependencies ? 'Reaches through other blocks' : 'Depends on it through other blocks'} paths={indirect} startName={name} />
      )}
      {result.missing.length > 0 && (
        <p className="impact__missing" role="status">
          {result.missing.map((one) => (
            <span key={one.diagramId}>
              {one.from} opens a diagram that is not kept here, so its paths stop at this drawing’s edge.
            </span>
          ))}
        </p>
      )}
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

function PathGroup({ title, paths, startName }: { title: string; paths: ImpactPath[]; startName: string }) {
  return (
    <section className="impact__group">
      <h3 className="impact__heading">
        {title} ({paths.length})
      </h3>
      <ul className="impact__paths">
        {paths.map((path, index) => (
          <PathRow key={index} path={path} startName={startName} />
        ))}
      </ul>
    </section>
  )
}

function PathRow({ path, startName }: { path: ImpactPath; startName: string }) {
  const last = path.steps.at(-1)
  const teams = useMemo(() => {
    const model = useDiagram.getState().model
    const openId = useDiagrams.getState().id
    const owners = new Set<string>()
    for (const step of path.steps) {
      if (step.diagramId !== openId) continue
      const owner = aboutValueOf(resolveAbout(model.nodes, model.about, step.blockId), 'owner')
      if (owner) owners.add(owner)
    }
    return [...owners]
  }, [path])
  void startName

  return (
    <li className="impact__path">
      <button
        type="button"
        className="impact__open link-button"
        onClick={() => void openSearchHit({ diagramId: path.steps[0]!.diagramId, blockId: path.steps[0]!.blockId })}
      >
        {path.steps.map((step, index) => (
          <span key={`${step.diagramId}:${step.blockId}:${index}`} className="impact__step">
            {step.name}
            {step.edgeKind !== undefined && <span className="impact__kind"> ({KIND_WORDS[step.edgeKind]})</span>}
            {index < path.steps.length - 1 && <span className="impact__arrow"> → </span>}
          </span>
        ))}
      </button>
      {teams.length > 0 && <span className="impact__teams">could affect {teams.join(', ')}</span>}
      {last?.edgeKind !== undefined && <span className="impact__reach">last step {KIND_WORDS[last.edgeKind]} this one</span>}
    </li>
  )
}

