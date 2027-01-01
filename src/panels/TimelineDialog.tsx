import { History, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useT } from '../i18n/useT.ts'
import { changedBetween } from '../io/proposalChange.ts'
import {
  buildLocalRevisions,
  collectTimelineDecisions,
  diffTimelineRevisions,
  isConfirmedEmptyHistory,
  mergeTimelineRevisions,
} from '../io/timeline.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { usePhoneWindow } from '../state/layout.ts'
import { useDiagram } from '../state/store.ts'
import { originOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { useEditingLocked, useViewOnlyChrome } from '../state/editingLock.ts'
import { Dialog } from './Dialog.tsx'
import { loadTeamVersionList, loadTeamVersionSnapshots, openTeamRevision, returnFromTimeline, selectTimelineEndpoint } from './timelineActions.ts'
import { buildRevisionDisplays, editRouteMessageKey, singleVersionHintKey } from './timelineDisplay.ts'
import { DiagramProposal } from './ProposedChange.tsx'
import { TimelineDiffPanel } from './TimelineDiffPanel.tsx'
import { TimelineRevisionList } from './TimelineRevisionList.tsx'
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
  const t = useT()
  const phone = usePhoneWindow()
  const openId = useDiagrams((state) => state.id)
  const history = useLocalVersions(openId)
  const locked = useEditingLocked()
  const viewOnly = useViewOnlyChrome()
  const overviewOpen = useUi(s => s.overview)
  const presenting = useUi(s => s.presenting !== null)
  const staleTab = useUi(s => s.staleTab !== null)
  const baseEditable = !viewOnly && !presenting && !staleTab
  const editable = !locked && !presenting && !staleTab
  const kept = useDiagramsKept()
  const model = useDiagram((state) => state.model)
  const packs = useDiagram(state => state.packs)
  const [reviewId, setReviewId] = useState<string | null>(null)
  const [revealId, setRevealId] = useState<string | null>(null)
  const clearReveal = useCallback(() => setRevealId(null), [])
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
  const displays = useMemo(() => buildRevisionDisplays(revisions, t), [revisions, t])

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
  const activeReview = candidate !== null && reviewId === candidate.id
  const hasProposalChanges = useMemo(() => {
    if (!snapshot || !baseEditable) return false
    const changed = changedBetween(model, snapshot)
    return changed.blocksAdded.length > 0 || changed.blocksRemoved.length > 0 || changed.blocksChanged.length > 0 ||
      changed.connectionsAdded.length > 0 || changed.connectionsRemoved.length > 0 || changed.connectionsChanged.length > 0
  }, [snapshot, baseEditable, model])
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

  const fromDisplay = fromRevision ? displays.get(fromRevision.id) : undefined
  const toDisplay = toRevision ? displays.get(toRevision.id) : undefined
  const candidateDisplay = candidate ? displays.get(candidate.id) : undefined
  const routeKey = editRouteMessageKey({ viewOnly, presenting, staleTab, phone, overviewOpen })
  const singleKey = singleVersionHintKey({
    teamStatus: effectiveTeamStatus,
    editable,
    awayFromPresent,
    viewOnly,
    presenting,
    staleTab,
  })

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

        {routeKey && <p className="timeline__note">{t(routeKey)}</p>}
        {!editable && !awayFromPresent && (presenting || staleTab) && (
          <p className="timeline__note">{t('history.readOnlyUnavailable')}</p>
        )}
        {history.error && <p role="alert" className="timeline__notice">{history.error}</p>}
        {editable && !awayFromPresent && openId && (
          <NameVersion id={openId} model={model} saved={rows => {
            history.setRows(rows)
            const savedId = rows[0]?.id
            if (!savedId) return
            setFromId(savedId)
            setToId('current')
            setRevealId(savedId)
            const merged = mergeTimelineRevisions([...localRevisions, ...rows], effectiveTeamRevisions)
            return buildRevisionDisplays(merged, t).get(savedId)?.label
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
          <TimelineRevisionList
            revisions={revisions}
            displays={displays}
            effectiveFromId={effectiveFromId}
            effectiveToId={effectiveToId}
            hasHistory={hasHistory}
            awayFromPresent={awayFromPresent}
            revealId={revealId}
            onRevealed={clearReveal}
            onOpen={openRevision}
            onChooseFrom={chooseFrom}
            onChooseTo={chooseTo}
          />

          <div>
            <TimelineDiffPanel
              hasHistory={hasHistory}
              confirmedEmpty={confirmedEmpty}
              fromRevision={fromRevision}
              toRevision={toRevision}
              fromDisplay={fromDisplay}
              toDisplay={toDisplay}
              singleVersionKey={singleKey}
              sameRevision={effectiveFromId === effectiveToId}
              scopeMismatch={scopeMismatch}
              loadError={loadError}
              comparison={comparison}
              onSelectTarget={showTargetOnCanvas}
            />
            {candidate && snapshot && editable && (
              <RestoreVersion
                key={candidate.id}
                id={openId}
                model={model}
                snapshot={snapshot}
                label={candidateDisplay?.withDate ?? candidate.label}
              />
            )}
            {/* Keep the active review mounted while its own preview holds previewLock; only block opening a new review when locked elsewhere. */}
            {candidate && snapshot && hasProposalChanges && (activeReview ? baseEditable : editable) && (
              activeReview
                ? <DiagramProposal key={candidate.id} mine={model} other={snapshot} name={candidateDisplay?.label ?? candidate.label} packs={packs} />
                : <button type="button" className="button" onClick={() => setReviewId(candidate.id)}>Choose individual changes</button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
