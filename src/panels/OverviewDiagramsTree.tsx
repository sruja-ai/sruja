import { ChevronDown, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { StoredDiagram } from '../io/storage.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { blockRowsOf, type OverviewBlockRow, type OverviewDiagramRow, type OverviewSystem, type OverviewTarget } from './systemOverview.ts'

/** Every diagram of the system, from the whole to the parts, each opening with the browser's own history. */
export function DiagramsTree({
  system,
  members,
  onOpen,
}: {
  system: OverviewSystem
  members: readonly StoredDiagram[]
  onOpen: (target: OverviewTarget) => void
}) {
  return (
    <ol className="overview__diagrams">
      {system.diagrams.map((row) => (
        <DiagramRow key={row.id} row={row} members={members} current={row.id === system.currentDiagramId} onOpen={onOpen} />
      ))}
    </ol>
  )
}

/** One diagram of the system: its name and level, its counts, and its blocks one ask away. */
function DiagramRow({
  row,
  members,
  current,
  onOpen,
}: {
  row: OverviewDiagramRow
  members: readonly StoredDiagram[]
  current: boolean
  onOpen: (target: OverviewTarget) => void
}) {
  const [shown, setShown] = useState(false)
  const diagram = members.find((one) => one.id === row.id)
  const blocks = useMemo(() => (diagram ? blockRowsOf(diagram.model, packRegistry.activeFor(diagram.model.packs).packs) : []), [diagram])

  return (
    <li className="overview__diagram" aria-level={row.depth + 1} style={{ paddingInlineStart: `calc(var(--space-8) + ${row.depth * 20}px)` }}>
      <div className="overview__diagram-row">
        <button
          type="button"
          className="overview__diagram-name"
          aria-current={current || undefined}
          title={`Open "${row.name}"`}
          onClick={() => onOpen({ diagramId: row.id })}
        >
          {row.name}
          {row.level !== undefined && <span className="overview__level">{LEVEL_LABEL[row.level]}</span>}
          {current && <span className="overview__here">Last viewed</span>}
        </button>
        <span className="overview__counts">
          {`${row.blocks} block${row.blocks === 1 ? '' : 's'} inside${row.questions > 0 ? ` · ${row.questions} open question${row.questions === 1 ? '' : 's'}` : ''}`}
        </span>
        {blocks.length > 0 && (
          <button
            type="button"
            className="overview__fold"
            aria-expanded={shown}
            aria-label={shown ? `Hide the parts of "${row.name}"` : `Show the parts of "${row.name}"`}
            onClick={() => setShown((at) => !at)}
          >
            {shown ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          </button>
        )}
      </div>
      {shown && <BlockList diagramId={row.id} blocks={blocks} onOpen={onOpen} />}
    </li>
  )
}

/** The parts of one diagram, in reading order, each opening the diagram with that block picked. */
function BlockList({ diagramId, blocks, onOpen }: { diagramId: string; blocks: readonly OverviewBlockRow[]; onOpen: (target: OverviewTarget) => void }) {
  return (
    <ul className="overview__blocks">
      {blocks.map((block) => (
        <li key={block.id}>
          <button type="button" className="overview__block" title={`Open "${block.name}"`} onClick={() => onOpen({ diagramId, blockId: block.id })}>
            {block.name}
            <span className="overview__block-type">{block.typeLabel}</span>
            {block.opens !== undefined && <span className="overview__block-opens">has a drawing inside</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}
