import { type ReviewCounts, questionWords, blockerWords } from '../io/reviewCounts.ts'
import { Fragment, useMemo, useState } from 'react'
import { packRegistry } from '../packs/appRegistry.ts'
import { severityLabel } from '../rules/severity.ts'
import { dossierOf } from '../io/dossier.ts'
import type { Dossier } from '../io/dossier.ts'
import type { SystemReview } from '../io/systemReview.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { usePacksReady } from '../state/packsReady.ts'
import { jumpTo } from './overviewJump.ts'
import { freshnessWordsOf, ownerReadsOf, ownershipWordsOf, questionRowsOf } from './overviewOps.ts'
import type { OwnerRead, QuestionRow } from './overviewOps.ts'
import { ResponsibleNames } from './ResponsibleNames.tsx'

/*
 * What an operational reader needs from the overview: who owns each part and where to verify it,
 * which questions are waiting, why each one matters, and where to read the review it came from.
 * It reads what the dossier and the review already count — the same numbers, the same semantics —
 * and says plainly when nothing is recorded. No count here is a word about production.
 */

/** The Ownership tab: who owns each part, inherited values said as such, the safe links, and how
    fresh the reading of the system is. Reads the dossier, the way the dossier sheet reads it. */
export function OverviewOwnership({ members, focusId }: { members: readonly StoredDiagram[]; focusId: string }) {
  const packsReady = usePacksReady()
  const dossier = useMemo(() => {
    void packsReady
    return dossierOf(members, focusId, (one) => packRegistry.activeFor(one.packs).packs, focusId)
  }, [members, focusId, packsReady])
  return <Ownership dossier={dossier} />
}

/** The Review tab: the questions the review waits on, worst first, each precise to its diagram and
    target, with who owns each target beside it as the dossier reads it. Counts exactly what the
    review counts, and no more. */
export function OverviewReview({ members, review, focusId }: { members: readonly StoredDiagram[]; review: SystemReview; focusId: string }) {
  const packsReady = usePacksReady()
  const read = useMemo(() => {
    void packsReady
    const dossier = dossierOf(members, focusId, (one) => packRegistry.activeFor(one.packs).packs, focusId)
    return { dossier, rows: questionRowsOf(review.diagrams, members, ownerReadsOf(dossier, members)) }
  }, [review, members, focusId, packsReady])
  return <Questions dossier={read.dossier} rows={read.rows} counts={review.counts} members={members} />
}

/** Who is responsible for each aspect, under the name of each diagram that says it. Nothing where none does. */
function ResponsibleByDiagram({ dossier }: { dossier: Dossier }) {
  const named = dossier.diagrams.filter((diagram) => diagram.responsibilities !== undefined)
  if (named.length === 0) return null
  return (
    <ul className="overview__ownership-list">
      {named.map((diagram) => (
        <li key={diagram.id}>
          <span className="overview__chosen-name">{diagram.name}</span>
          <ResponsibleNames responsibilities={diagram.responsibilities} />
        </li>
      ))}
    </ul>
  )
}

/** Ownership across the system: who is named, who is not, and the links each part keeps. */
function Ownership({ dossier }: { dossier: Dossier }) {
  const [shown, setShown] = useState(false)
  const { owned, unowned } = ownershipWordsOf(dossier)
  const fresh = freshnessWordsOf(dossier)

  return (
    <div className="overview__ownership">
      <p className="overview__note">
        {owned} of {owned + unowned} part{owned + unowned === 1 ? '' : 's'} {owned + unowned === 1 ? 'names' : 'name'} an owner.{' '}
        {unowned > 0 ? `${unowned} have no owner recorded — that is missing metadata, not a gap in production.` : ''}
        {fresh !== null && ` How fresh the reading is: ${fresh.said}.`}
      </p>
      <ResponsibleByDiagram dossier={dossier} />
      <button type="button" className="overview__fold-line" aria-expanded={shown} onClick={() => setShown((at) => !at)}>
        {shown ? 'Put the owners away' : 'Show the owners, diagram by diagram'}
      </button>
      {shown && (
        <ul className="overview__ownership-list">
          {dossier.diagrams.map((diagram) => (
            <li key={diagram.id}>
              <span className="overview__chosen-name">{diagram.name}</span>
              <ul className="overview__owned">
                {diagram.blocks.map((block) => (
                  <li key={block.id} className="overview__owned-row">
                    <span className="overview__hop-said">
                      {block.name}
                      {block.owner !== undefined ? (
                        <>
                          {' '}
                          · {block.owner}
                          {block.ownerFrom !== undefined && <span className="overview__participant-how"> (from {block.ownerFrom})</span>}
                        </>
                      ) : (
                        <span className="overview__participant-how"> · no owner recorded</span>
                      )}
                    </span>
                    <span className="overview__owned-links">
                      {block.links.map((link) => (
                        <a key={link.key} className="overview__hop-open" href={link.href} target="_blank" rel="noopener noreferrer">
                          {link.label}
                        </a>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Who owns a place a question asks about, said as the Ownership tab says it: the owner in the row's own words, and
    only where it was read from kept quiet. A connection has two ends, each read as its own block is. */
function OwnerReads({ reads }: { reads: readonly OwnerRead[] }) {
  if (reads.every((read) => read.owner === undefined)) {
    return <span className="overview__participant-how"> · {reads.length === 1 ? 'no owner recorded' : 'no owner recorded on either end'}</span>
  }
  return (
    <span className="overview__question-owner">
      {' · '}
      {reads.map((read, at) => (
        <Fragment key={at}>
          {at > 0 && ' → '}
          {read.owner === undefined ? (
            <span className="overview__participant-how">no owner recorded</span>
          ) : (
            <>
              {read.owner}
              {read.from !== undefined && <span className="overview__participant-how"> (from {read.from})</span>}
            </>
          )}
        </Fragment>
      ))}
    </span>
  )
}

/** The waiting questions, worst first. Each target jumps to the precise diagram, target and review. */
function Questions({ dossier, rows, counts, members }: { dossier: Dossier; rows: readonly QuestionRow[]; counts: ReviewCounts; members: readonly StoredDiagram[] }) {
  return (
    <div className="overview__questions">
      {counts.proven + counts.unverified > 0 && <p className="overview__note">CI blockers · {blockerWords(counts)}</p>}
      <ResponsibleByDiagram dossier={dossier} />
      {rows.length === 0 ? (
        <p className="overview__note">No questions are waiting on this system. That says nothing about how it runs in production.</p>
      ) : (
        <>
          <p className="overview__note">
            {questionWords(counts)} waiting.
          </p>
          <ul className="overview__question-list">
            {rows.map((row, at) => (
              <li key={`${row.diagramId}:${at}`} className="overview__question">
                <span className={`overview__severity is-${row.severity}`}>{severityLabel(row.severity)}</span>
                <span className="overview__question-body">
                  <span className="overview__question-ask">{row.question}</span>
                  <span className="overview__question-why">{row.why}</span>
                  {row.unconfirmed && <span className="overview__participant-how">Part of what this reads was never confirmed by a person.</span>}
                  <span className="overview__question-targets">
                    In {row.diagramName}:{' '}
                    {row.targets.map((target) => (
                      <span key={target.targetId} className="overview__question-target">
                        <button
                          type="button"
                          className="overview__choose"
                          onClick={(event) => void jumpTo(row.diagramId, target.targetId, target.key, members, event.detail > 0)}
                        >
                          {target.name}
                        </button>
                        {target.owners !== undefined && <OwnerReads reads={target.owners} />}
                      </span>
                    ))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
