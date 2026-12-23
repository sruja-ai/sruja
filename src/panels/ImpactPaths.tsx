import { useMemo } from 'react'
import type { EdgeKind, ImpactPath, MissingLink } from '../io/impact.ts'
import { aboutValueOf, resolveAbout } from '../model/about.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { openImpactBlock } from './openLinkPlace.ts'

/** The path of one row. `reaches` names the block it leads to, where the sheet asks about more than one. */
type RowPath = ImpactPath & { reaches?: string }

/** What the block at each end of a connection does to the other: the one that depends, then the one it depends on. */
const KIND_WORDS: Record<EdgeKind, { dependent: string; dependency: string }> = {
  sync: { dependent: 'waits for an answer from', dependency: 'answers' },
  async: { dependent: 'asks without waiting', dependency: 'is asked, without waiting, by' },
  event: { dependent: 'sends messages to', dependency: 'gets messages from' },
  queued: { dependent: 'takes messages from', dependency: 'supplies messages to' },
  read: { dependent: 'reads from', dependency: 'is read by' },
  write: { dependent: 'writes to', dependency: 'is written to by' },
  'read-write': { dependent: 'reads and writes', dependency: 'is read and written by' },
  stream: { dependent: 'streams to', dependency: 'gets a stream from' },
  uses: { dependent: 'uses', dependency: 'is used by' },
  implements: { dependent: 'implements', dependency: 'is implemented by' },
  depends: { dependent: 'depends on', dependency: 'is needed by' },
  unclear: { dependent: 'is joined to, unnamed how', dependency: 'is joined to, unnamed how' },
}

type PathEnd = 'dependent' | 'dependency'

/**
 * A heading with the number of paths, and a row for each. `end` says what the paths start with, so that every step reads
 * the right way round. `onOpen` runs before a row opens its block, to close the sheet.
 */
export function PathGroup({ title, paths, end = 'dependent', onOpen }: { title: string; paths: readonly RowPath[]; end?: PathEnd; onOpen: () => void }) {
  return (
    <section className="impact__group">
      <h3 className="impact__heading">
        {title} ({paths.length})
      </h3>
      <ul className="impact__paths">
        {paths.map((path) => (
          <PathRow key={path.steps.map((step) => `${step.diagramId}:${step.blockId}`).join(' ')} path={path} end={end} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  )
}

function PathRow({ path, end, onOpen }: { path: RowPath; end: PathEnd; onOpen: () => void }) {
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
          void openImpactBlock(first)
        }}
      >
        {path.steps.map((step, index) => (
          <span key={`${step.diagramId}:${step.blockId}:${index}`} className="impact__step">
            {step.name}
            {step.edgeKind !== undefined && <span className="impact__kind"> ({KIND_WORDS[step.edgeKind][end]})</span>}
            {index < path.steps.length - 1 && <span className="impact__arrow"> → </span>}
          </span>
        ))}
      </button>
      {teams.length > 0 && <span className="impact__teams">could affect {teams.join(', ')}</span>}
      {path.reaches !== undefined && <span className="impact__reach">leads to {path.reaches}</span>}
      {path.reaches === undefined && last?.edgeKind !== undefined && <span className="impact__reach">last step {KIND_WORDS[last.edgeKind][end]} this one</span>}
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
