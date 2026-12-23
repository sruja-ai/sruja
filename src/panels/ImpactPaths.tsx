import { useMemo } from 'react'
import type { EdgeKind, ImpactPath, MissingLink } from '../io/impact.ts'
import { aboutValueOf, resolveAbout } from '../model/about.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { openSearchHit } from '../state/search.ts'
import { useDiagram } from '../state/store.ts'

/** The path of one row. `reaches` names the block it leads to, where the sheet asks about more than one. */
type RowPath = ImpactPath & { reaches?: string }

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

/** A heading with the number of paths, and a row for each. `onOpen` runs before a row opens its block, to close the sheet. */
export function PathGroup({ title, paths, onOpen }: { title: string; paths: readonly RowPath[]; onOpen: () => void }) {
  return (
    <section className="impact__group">
      <h3 className="impact__heading">
        {title} ({paths.length})
      </h3>
      <ul className="impact__paths">
        {paths.map((path) => (
          <PathRow key={path.steps.map((step) => `${step.diagramId}:${step.blockId}`).join(' ')} path={path} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  )
}

function PathRow({ path, onOpen }: { path: RowPath; onOpen: () => void }) {
  const [first] = path.steps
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

  if (!first) return null
  return (
    <li className="impact__path">
      <button
        type="button"
        className="impact__open link-button"
        onClick={() => {
          onOpen()
          void openSearchHit(first)
        }}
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
      {path.reaches !== undefined && <span className="impact__reach">leads to {path.reaches}</span>}
      {path.reaches === undefined && last?.edgeKind !== undefined && <span className="impact__reach">last step {KIND_WORDS[last.edgeKind]} this one</span>}
    </li>
  )
}

/** Says which paths stop because a diagram is not kept here. Draws nothing when none do. */
export function MissingDiagrams({ missing }: { missing: readonly MissingLink[] }) {
  if (missing.length === 0) return null
  return (
    <p className="impact__missing" role="status">
      {missing.map((one) => (
        <span key={one.diagramId}>{one.from} opens a diagram that is not kept here, so its paths stop at this drawing’s edge. </span>
      ))}
    </p>
  )
}
