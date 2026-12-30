import { History, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { changedBetween } from '../io/proposal.ts'
import {
  buildLocalRevisions,
  collectTimelineDecisions,
  diffTimelineRevisions,
  formatTimelineDate,
  isConfirmedEmptyHistory,
  mergeTimelineRevisions,
  parseTimelineDate,
  scopeLabelOf,
  sourceLabelOf,
} from '../io/timeline.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { originOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { loadTeamVersionList, loadTeamVersionSnapshots, openTeamRevision, returnFromTimeline, selectTimelineEndpoint } from './timelineActions.ts'
import { DiagramProposal } from './ProposedChange.tsx'
import { TimelineDiffPanel } from './TimelineDiffPanel.tsx'
import { useLocalVersions } from './useLocalVersions.ts'
import { NameVersion, RestoreVersion } from './LocalVersions.tsx'
import './timeline.css'

/**
 * Navigable timeline of existing saved and published revisions for the open diagram (#281).
 * Never infers architectural events that are not backed by a saved baseline or published version.
 */
export function TimelineDialog() {
  const open = useUi((state) => state.timeline)
  const openId = useDiagrams((state) => state.id)
  if (!open) return null
  return <TimelineContent key={openId} />
}

function TimelineContent() {
  const openId = useDiagrams((state) => state.id)
  const history = useLocalVersions(openId)
  const viewOnly = useUi(s => s.viewOnly)
  const editable = useUi(s => !s.viewOnly && !s.presenting && !s.staleTab)
  const kept = useDiagramsKept()
  const model = useDiagram((state) => state.model)
  const packs = useDiagram(state => state.packs)
  const [reviewId, setReviewId] = useState<string | null>(null)
  const origin = originOf(openId)
  // Set while the open diagram is an older revision opened from here.
  const awayFromPresent = useUi((state) => state.timelineVisits[openId] !== undefined)
  const savedAt = kept.find((entry) => entry.id === openId)?.savedAt
  const updatedIso = savedAt && savedAt > 0 ? new Date(savedAt).toISOString() : null

  const { revisions: localRevisions, legacyCheckedWithoutBaseline, baselineSnapshotUnavailable } = useMemo(
    () => buildLocalRevisions(model, updatedIso),
    [model, updatedIso],
  )

  const shareId = origin?.share ?? null
  const [teamRevisions, setTeamRevisions] = useState<TimelineRevision[]>([])
  const [teamStatus, setTeamStatus] = useState<'loading' | 'signed-out' | 'ready' | 'error'>('loading')
  const [teamError, setTeamError] = useState<string | null>(null)
  const [loadedModels, setLoadedModels] = useState<Record<string, { model: Model; matchedId: boolean }>>({})
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)

  const [fromId, setFromId] = useState<string | null>(null)
  const [toId, setToId] = useState<string>('current')

  const effectiveTeamStatus = shareId === null ? 'idle' : teamStatus
  const effectiveTeamRevisions = useMemo(
    () => (shareId === null ? [] : teamRevisions),
    [shareId, teamRevisions],
  )

  useEffect(() => {
    if (shareId === null) return
    let live = true
    void loadTeamVersionList(shareId).then((result) => {
      if (!live) return
      if (result.status === 'ready') {
        setTeamError(null)
        setTeamRevisions(result.revisions)
      } else if (result.status === 'error') {
        setTeamError(result.error)
      }
      setTeamStatus(result.status)
    })
    return () => {
      live = false
    }
  }, [shareId])

  const revisions = useMemo(
    () => mergeTimelineRevisions([...localRevisions, ...history.rows], effectiveTeamRevisions),
    [localRevisions, history.rows, effectiveTeamRevisions],
  )

  const effectiveFromId = useMemo(() => {
    if (fromId !== null && revisions.some((one) => one.id === fromId)) return fromId
    return revisions.find((one) => one.source !== 'current')?.id ?? null
  }, [fromId, revisions])

  const effectiveToId = useMemo(
    () => (revisions.some((one) => one.id === toId) ? toId : 'current'),
    [toId, revisions],
  )

  const fromRevision = revisions.find((one) => one.id === effectiveFromId) ?? null
  const toRevision = revisions.find((one) => one.id === effectiveToId) ?? null

  // Fetch team version models on demand when chosen for comparison.
  useEffect(() => {
    const needed = [fromRevision, toRevision].filter(
      (rev): rev is TimelineRevision =>
        rev !== null && rev.teamVersion !== undefined && rev.model === undefined && !(rev.id in loadedModels),
    )
    if (needed.length === 0) return
    let live = true
    void loadTeamVersionSnapshots(needed, openId).then(({ loaded, error }) => {
      if (!live) return
      if (Object.keys(loaded).length > 0) setLoadedModels((prev) => ({ ...prev, ...loaded }))
      setLoadError(error)
    })
    return () => {
      live = false
    }
  }, [fromRevision, toRevision, loadedModels, openId, retryCount])

  const modelOf = (rev: TimelineRevision | null): Model | null => {
    if (!rev) return null
    return rev.model ?? loadedModels[rev.id]?.model ?? null
  }

  const fromModel = modelOf(fromRevision)
  const toModel = modelOf(toRevision)
  const scopeMismatch =
    (fromRevision !== null && loadedModels[fromRevision.id]?.matchedId === false) ||
    (toRevision !== null && loadedModels[toRevision.id]?.matchedId === false)

  const comparison = useMemo(() => {
    // Never diff against a team bundle's fallback root diagram when this diagram's ID is absent.
    if (!fromModel || !toModel || effectiveFromId === effectiveToId || scopeMismatch) return null
    const baseline = effectiveFromId === 'review-baseline' ? 'before' : effectiveToId === 'review-baseline' ? 'after' : null
    return diffTimelineRevisions(fromModel, toModel, model, collectTimelineDecisions(fromModel, toModel, model), baseline)
  }, [fromModel, toModel, effectiveFromId, effectiveToId, scopeMismatch, model])

  // Review baselines are partial. Only local snapshots and exact matches from team versions are complete.
  const candidate = effectiveFromId === 'current' ? toRevision : effectiveToId === 'current' ? fromRevision : null
  const snapshot = (candidate?.teamVersion || candidate?.source === 'local') && comparison && !awayFromPresent ? modelOf(candidate) : null
  const hasProposalChanges = useMemo(() => {
    if (!snapshot || !editable) return false
    const changed = changedBetween(model, snapshot)
    return changed.blocksAdded.length > 0 || changed.blocksRemoved.length > 0 || changed.blocksChanged.length > 0 ||
      changed.connectionsAdded.length > 0 || changed.connectionsRemoved.length > 0 || changed.connectionsChanged.length > 0
  }, [snapshot, editable, model])
  const close = () => useUi.getState().setTimeline(false)
  const chooseFrom = (id: string) => {
    const next = selectTimelineEndpoint(id, effectiveFromId, loadError)
    setLoadError(null)
    setFromId(next.id)
    if (next.retry) setRetryCount((n) => n + 1)
  }
  const chooseTo = (id: string) => {
    const next = selectTimelineEndpoint(id, effectiveToId, loadError)
    setLoadError(null)
    setToId(next.id)
    if (next.retry) setRetryCount((n) => n + 1)
  }
  const returnToPresent = () => {
    setToId('current')
    setFromId(revisions.find((one) => one.source !== 'current')?.id ?? null)
    returnFromTimeline(openId)
  }

  const hasHistory = revisions.length > 1
  const confirmedEmpty = isConfirmedEmptyHistory(revisions.length, {
    teamStatus: effectiveTeamStatus,
    legacyCheckedWithoutBaseline,
    baselineSnapshotUnavailable,
  })

  const openRevision = (rev: TimelineRevision) => {
    if (rev.source === 'current') {
      close()
      return
    }
    openTeamRevision(rev, openId)
  }

  const showTargetOnCanvas = (targetId: string) => {
    const isEdge = model.edges.some((edge) => edge.id === targetId)
    useUi.getState().select(isEdge ? { edges: [targetId] } : { nodes: [targetId] })
    close()
  }

  return (
    <Dialog title="Version history" onClose={close} wide>
      <div className="timeline">
        <div className="timeline__intro">
          <p className="timeline__note">
            This browser keeps named versions, 20 automatic saves and 5 backups made before restores. Clearing site data removes them.
          </p>
          {awayFromPresent && (
            <button type="button" className="button" onClick={returnToPresent} data-first>
              <RotateCcw size={14} aria-hidden="true" />
              Return to present
            </button>
          )}
        </div>

        {viewOnly && <p className="timeline__note">To save or restore a version, choose Edit diagram from the diagram’s More menu.</p>}
        {history.error && <p role="alert" className="timeline__notice">{history.error}</p>}
        {editable && !awayFromPresent && openId && (
          <NameVersion id={openId} model={model} saved={rows => {
            history.setRows(rows)
            setFromId(rows[0]!.id)
            setToId('current')
          }} />
        )}
        {effectiveTeamStatus === 'loading' && (
          <p className="timeline__notice" role="status">Loading published team versions…</p>
        )}
        {effectiveTeamStatus === 'signed-out' && (
          <p className="timeline__notice">
            Sign in to load published team versions for this link. Local revisions are still shown below.
          </p>
        )}
        {effectiveTeamStatus === 'error' && teamError && (
          <p className="timeline__notice" role="alert">
            Could not load published team versions: {teamError}
          </p>
        )}
        {legacyCheckedWithoutBaseline && (
          <p className="timeline__notice">
            This diagram has a previous checked date without a saved structural snapshot, so that review cannot be compared.
          </p>
        )}
        {baselineSnapshotUnavailable && (
          <p className="timeline__notice">
            This diagram has a review baseline record, but its snapshot is empty or unreadable and cannot be compared.
          </p>
        )}
        {confirmedEmpty && !history.error && (
          <p className="timeline__notice">
            <History size={14} aria-hidden="true" /> No earlier revisions are recorded yet. Save a version before trying a change, or edit the drawing to start automatic history.
          </p>
        )}

        <div className="timeline__layout">
          <section aria-label="Versions">
            <h3 className="timeline__heading">Versions ({revisions.length})</h3>
            <ol className="timeline__list">
              {revisions.map((rev) => {
                const isFrom = rev.id === effectiveFromId
                const isTo = rev.id === effectiveToId
                const validDate = parseTimelineDate(rev.at) !== null
                return (
                  <li key={rev.id} className={isFrom || isTo ? 'timeline__milestone is-selected' : 'timeline__milestone'}>
                    <div className="timeline__milestone-head">
                      <span className="timeline__label">{rev.label}</span>
                      <span className="timeline__badge">{sourceLabelOf(rev.source)}</span>
                      {rev.source !== 'local' && <span className="timeline__badge">{scopeLabelOf(rev.scope)}</span>}
                    </div>
                    <div className="timeline__meta">
                      {validDate && rev.at ? (
                        <time dateTime={rev.at}>{formatTimelineDate(rev.at)}</time>
                      ) : (
                        <span>Date unavailable</span>
                      )}
                      {rev.by && <span>by {rev.by}</span>}
                    </div>
                    {rev.note && <p className="timeline__milestone-note">{rev.note}</p>}
                    {rev.summaryLines.length > 0 && (
                      <ul className="timeline__summary-lines">
                        {rev.summaryLines.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    )}
                    <div className="timeline__actions">
                      {rev.openable && (
                        <button
                          type="button"
                          className="button"
                          aria-label={rev.source === 'current' ? undefined : `Open ${rev.label}`}
                          onClick={() => openRevision(rev)}
                          data-first={rev.source === 'current' && !awayFromPresent ? true : undefined}
                        >
                          {rev.source === 'current' ? 'Back to diagram' : 'Open'}
                        </button>
                      )}
                      {hasHistory && (
                        <>
                          <button
                            type="button"
                            className={isFrom ? 'button is-active' : 'button'}
                            aria-pressed={isFrom}
                            aria-label={`Compare from ${rev.label}`}
                            onClick={() => chooseFrom(rev.id)}
                          >
                            From
                          </button>
                          <button
                            type="button"
                            className={isTo ? 'button is-active' : 'button'}
                            aria-pressed={isTo}
                            aria-label={`Compare to ${rev.label}`}
                            onClick={() => chooseTo(rev.id)}
                          >
                            To
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
            </ol>
          </section>

          <div>
          {candidate && snapshot && editable && (
            <RestoreVersion key={candidate.id} id={openId} model={model} snapshot={snapshot} label={candidate.label + ' · ' + formatTimelineDate(candidate.at)} />
          )}
          {candidate && snapshot && editable && hasProposalChanges && (
            reviewId === candidate.id
              ? <DiagramProposal key={candidate.id} mine={model} other={snapshot} name={candidate.label} packs={packs} />
              : <button type="button" className="button" onClick={() => setReviewId(candidate.id)}>Choose individual changes</button>
          )}
          <TimelineDiffPanel
            hasHistory={hasHistory}
            confirmedEmpty={confirmedEmpty}
            fromRevision={fromRevision}
            toRevision={toRevision}
            sameRevision={effectiveFromId === effectiveToId}
            scopeMismatch={scopeMismatch}
            loadError={loadError}
            comparison={comparison}
            onSelectTarget={showTargetOnCanvas}
          />
          </div>
        </div>
      </div>
    </Dialog>
  )
}
