import { useState } from 'react'
import type { Model } from '../model/types.ts'
import { loadSaved } from '../io/storage.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { PackManifest } from '../packs/types.ts'
import { packsOf } from '../state/peek.ts'
import { downloadReviewStats, reviewStatsOf } from '../state/reviewStats.ts'

/**
 * What the review has asked, counted: one row per diagram kept in this browser, and all of them
 * together. The counts are made here and sent nowhere; the file is the person's to send by hand.
 */
export function ReviewStats() {
  const [open, setOpen] = useState(false)
  const [diagrams, setDiagrams] = useState<readonly StoredDiagram[] | null>(null)

  // The kept diagrams are read when they are asked for, and not on every change of the drawing: the
  // review stands open by default, and a read of the whole book per commit is a read too many.
  const toggle = () => {
    if (!open) setDiagrams(loadSaved().saved?.diagrams ?? [])
    setOpen((shown) => !shown)
  }

  return (
    <section className="review__stats">
      <button type="button" className="form-section__fold" aria-expanded={open} onClick={toggle}>
        What the review has asked, counted
      </button>
      {open && diagrams !== null && (
        <>
          <ReviewStatsTable diagrams={diagrams} packsOf={packsOf} />
          <button type="button" className="button" onClick={() => downloadReviewStats(diagrams, packsOf)}>
            Download the counts as a JSON file
          </button>
        </>
      )}
    </section>
  )
}

/** The counts, one row per diagram kept here, and all of them together. */
export function ReviewStatsTable({ diagrams, packsOf }: { diagrams: readonly StoredDiagram[]; packsOf: (model: Model) => readonly PackManifest[] }) {
  const said = reviewStatsOf(diagrams, packsOf)
  return (
    <table className="stats">
      <thead>
        <tr>
          <th scope="col">Diagram</th>
          <th scope="col">Asked</th>
          <th scope="col">Put aside</th>
          <th scope="col">Resolved by a change</th>
        </tr>
      </thead>
      <tbody>
        {said.diagrams.map((row) => (
          <tr key={row.id}>
            <td>{row.name}</td>
            <td>{row.raised}</td>
            <td>{row.putAside}</td>
            <td>{row.resolved}</td>
          </tr>
        ))}
        <tr className="stats__totals">
          <td>In all</td>
          <td>{said.totals.raised}</td>
          <td>{said.totals.putAside}</td>
          <td>{said.totals.resolved}</td>
        </tr>
      </tbody>
    </table>
  )
}
