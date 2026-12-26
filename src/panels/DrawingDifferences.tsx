import { CapacityComparison } from './CapacityComparison.tsx'
import { useMemo } from 'react'
import { differenceCount, drawingDifferences } from '../io/drawingDifferences.ts'
import type { ChangedRow, DrawingDifferences as Differences, SettingChange } from '../io/drawingDifferences.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'

type DrawingDifferencesProps = { mine: Model; other: Model; packs: readonly PackManifest[]; otherPacks: readonly PackManifest[]; otherName: string; onShow?: () => void }

/** The blocks and connections that differ between the open diagram and another one, for the Compare designs sheet. `onShow` marks them on the diagram. */
export function DrawingDifferences({ mine, other, packs, otherPacks, otherName, onShow }: DrawingDifferencesProps) {
  const differences = useMemo(() => drawingDifferences({ model: mine, packs }, { model: other, packs: otherPacks }), [mine, other, packs, otherPacks])
  const { onlyInMine, changed } = differences
  // What is only in the other design is not drawn here, so on its own it leaves nothing to show.
  const anyHere = onlyInMine.blocks.length + onlyInMine.connections.length + changed.length > 0
  return (
    <section className="compare__drawing" aria-label="What is drawn differently">
      <h3 className="compare__drawing-title">What is drawn differently</h3>
      <CapacityComparison current={{ model: mine, packs }} proposed={{ model: other, packs: otherPacks }} name={otherName} />
      {differenceCount(differences) === 0 ? (
        <p className="compare__empty">Both diagrams have the same blocks and connections, with the same settings.</p>
      ) : (
        <>
          {onShow && anyHere && (
            <div>
              <button type="button" className="button" onClick={onShow}>
                Show on the diagram
              </button>
            </div>
          )}
          <OnlyInOne title={`Only in ${otherName}`} rows={differences.onlyInOther} />
          <OnlyInOne title="Only in this diagram" rows={differences.onlyInMine} />
          <Changed rows={differences.changed} otherName={otherName} />
        </>
      )}
    </section>
  )
}

function OnlyInOne({ title, rows }: { title: string; rows: Differences['onlyInMine'] }) {
  const count = rows.blocks.length + rows.connections.length
  if (count === 0) return null
  return (
    <section className="compare__group" aria-label={title}>
      <GroupTitle title={title} count={count} />
      <ul className="compare__list">
        {rows.blocks.map((block) => (
          <li key={`block:${block.id}`} className="compare__difference">
            {block.name}
            {block.type !== block.name && <span className="compare__about"> ({block.type})</span>}
          </li>
        ))}
        {rows.connections.map((connection) => (
          <li key={`connection:${connection.id}`} className="compare__difference">
            {connection.from} → {connection.to}
            {connection.label && <span className="compare__about"> “{connection.label}”</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Changed({ rows, otherName }: { rows: readonly ChangedRow[]; otherName: string }) {
  if (rows.length === 0) return null
  return (
    <section className="compare__group" aria-label="In both, set differently">
      <GroupTitle title="In both, set differently" count={rows.length} />
      <ul className="compare__list">
        {rows.map((row) => (
          <li key={`${row.kind}:${row.id}`} className="compare__difference">
            {row.what}
            <ul className="compare__settings">
              {row.changes.map((change) => (
                <li key={change.label}>{changeText(change, otherName)}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  )
}

function GroupTitle({ title, count }: { title: string; count: number }) {
  return (
    <h4 className="compare__group-title">
      {title} <span className="compare__group-count">{count}</span>
    </h4>
  )
}

const changeText = (change: SettingChange, otherName: string) =>
  change.before === undefined ? `${change.label}: differs` : `${change.label}: ${change.before} here, ${change.after} in ${otherName}`
