import { noReserve, reserveLabel } from '../io/capacityReserve.ts'
import { ReserveControls } from './ReserveControls.tsx'
import type { Lens } from '../io/navLink.ts'
import { visitLens } from '../state/lensNavigation.ts'
import { MaintenanceQueue } from './MaintenanceQueue.tsx'
import { questionWords } from '../io/reviewCounts.ts'
import { CAPACITY_FLAGS, FOLLOW_UP_NOTES, appliedPolicyOptionLabel, blockerSummary, groupFollowUpOptions, maintenanceScopeNote, portfolioExportNote, portfolioScopeLabel, reviewNeedLabel } from './portfolioFilters.ts'
import { ControlWorklist } from './ControlWorklist.tsx'
import { PolicyDeadlines } from './PolicyDeadlines.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { downloadBlob } from '../io/importExport.ts'
import { portfolioFacts, portfolioReport, portfolioScan, withServiceTargets, type CapacityService, type Portfolio, type PortfolioRow } from '../io/portfolio.ts'
import { sharingOn } from '../io/share.ts'
import { systemsOf } from '../io/systemMap.ts'
import { standingText } from '../io/versionStanding.ts'
import { workspacePortfolio } from '../io/workspacePortfolio.ts'
import { packRegistry, packsOfModel } from '../packs/appRegistry.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { followUpDay } from '../io/followUpDay.ts'
import type { OpenTask } from '../io/openTasks.ts'
import { ServiceTargets, TrafficPlanning } from './TrafficPlanning.tsx'
import { TaskAgenda, TaskDiscussion } from './TaskAgenda.tsx'
import { PortfolioWorkload } from './PortfolioWorkload.tsx'
import { PortfolioComparison } from './PortfolioComparison.tsx'
import { Dialog } from './Dialog.tsx'
import { openWaitingReview, openScannedVersion } from './versionReviewOpen.ts'
import './portfolio.css'

export function PortfolioSheet({ onClose }: { onClose: () => void }) {
  const auth = firebaseAuth()
  const [who, setWho] = useState(auth.current())
  useEffect(() => auth.whenChanged(setWho), [auth])
  const owner = sharingOn() && who?.hd ? ownerOf(who) : null
  return (
    <Dialog title="All systems" wide onClose={onClose}>
      <main className="systems-page">
        <Sources key={owner} owner={owner} />
      </main>
    </Dialog>
  )
}

function Sources({ owner }: { owner: string | null }) {
  const [workspace, setWorkspace] = useState(false)
  const [revision, setRevision] = useState(0)
  return (
    <>
      <div className="portfolio__actions">
        <button type="button" className="button" data-first aria-pressed={!workspace} onClick={() => setWorkspace(false)}>On this device</button>
        {owner && <button type="button" className="button" aria-pressed={workspace} onClick={() => setWorkspace(true)}>Workspace directory</button>}
        <button type="button" className="button" onClick={() => setRevision(n => n + 1)}>Refresh</button>
      </div>
      {workspace && owner ? <Directory key={revision} owner={owner} /> : <Local key={revision} />}
    </>
  )
}

function Local() {
  const kept = useDiagramsKept()
  const id = useDiagrams(state => state.id)
  const name = useDiagrams(state => state.name)
  const model = useDiagram(state => state.model)
  const [result, setResult] = useState<Portfolio | null>(null)
  useEffect(() => {
    let live = true
    void packRegistry.whenLoaded().then(() => {
      if (!live) return
      const scan = portfolioScan(Date.now(), false)
      for (const { top, members } of systemsOf(diagramsWithLive(id, model, kept, name))) {
        if (members.some(d => d.model.nodes.length)) scan.add({ id: top.id, name: top.name }, top.model, members, packsOfModel)
      }
      setResult(scan.finish())
    })
    return () => { live = false }
  }, [kept, id, model, name])
  return result ? <Results portfolio={result} /> : <p role="status">Reading local diagrams…</p>
}

function Directory({ owner }: { owner: string }) {
  const [includeReviews, setIncludeReviews] = useState(false)
  const [includeTasks, setIncludeTasks] = useState(false)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
  const [result, setResult] = useState<Portfolio | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!running) return
    let live = true
    const auth = firebaseAuth()
    const current = () => live && ownerOf(auth.current()) === owner
    async function scan() {
      try {
        const token = await auth.idToken()
        if (!current()) return
        const report = token && await workspacePortfolio(token, current, (done, all) => setProgress(done + ' of ' + all), includeTasks, includeReviews)
        if (!current()) return
        if (report) setResult(report)
        else setError(true)
      } catch {
        if (current()) setError(true)
      } finally {
        if (current()) setRunning(false)
      }
    }
    void scan()
    return () => { live = false }
  }, [running, owner, includeTasks, includeReviews])
  return (
    <>
      <p className="dialog__text">Reads the latest designs listed for your account. This counts as opening each link and clears its new-version indicator. Results stay in memory until you leave this view.</p>
      <label><input name="portfolio-tasks" type="checkbox" disabled={running} checked={includeTasks}
        onChange={event => { setIncludeTasks(event.target.checked); setResult(null) }} /> Include open tasks from discussions (one extra request per link)</label>
      <label><input name="portfolio-reviews" type="checkbox" disabled={running} checked={includeReviews}
        onChange={event => { setIncludeReviews(event.target.checked); setResult(null) }} /> Include version approvals (one extra request per link)</label>
      {running ? (
        <div className="portfolio__actions">
          <span role="status">Reading directory… {progress}</span>
          <button className="button" type="button" onClick={() => setRunning(false)}>Cancel</button>
        </div>
      ) : <button className="button" type="button" onClick={() => {
        setProgress(''); setResult(null); setError(false); setRunning(true)
      }}>Scan listed systems</button>}
      {error && <p role="alert">Could not read the directory. Check your sign-in and connection.</p>}
      {result && <Results key={result.at} portfolio={result} />}
    </>
  )
}

/** Return to the task that opened the discussion without keeping a detached button alive. */
function useTaskVisit() {
  const origin = useRef<HTMLButtonElement | null>(null)
  const [visited, setVisited] = useState(false)
  const reading = useUi(state => state.discussionThread !== null)
  useEffect(() => {
    const button = origin.current
    if (reading || !button) return
    const frame = requestAnimationFrame(() => {
      origin.current = null
      const focused = document.activeElement
      if (button.isConnected && (focused === document.body || focused === button.closest('[role="dialog"]'))) button.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [reading])
  function visit(button: HTMLButtonElement) {
    origin.current = button
    setVisited(true)
  }
  return { visit, visited }
}

function Results({ portfolio }: { portfolio: Portfolio }) {
  const { visit, visited } = useTaskVisit()
  const [taskOwner, setTaskOwner] = useState('')
  const [query, setQuery] = useState('')
  const [issue, setIssue] = useState('')
  const [policy, setPolicy] = useState('')
  const [missing, setMissing] = useState(false)
  const [reserve, setReserve] = useState(noReserve)
  const [factor, setFactor] = useState(1)
  const [capacity, setCapacity] = useState('100')
  const [lastTarget, setLastTarget] = useState(100)
  const [targets, setTargets] = useState(new Map<CapacityService, number>())
  const [planning, setPlanning] = useState(false)
  const [opening, setOpening] = useState(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  const limit = planning ? Number(capacity) : lastTarget
  const valid = Number.isFinite(limit) && limit > 0
  const scenario = useMemo(() => withServiceTargets(portfolio, targets), [portfolio, targets])
  const rows = useMemo(() => portfolioFacts(scenario, factor, limit, reserve), [scenario, factor, limit, reserve])
  const words = query.trim().toLowerCase()
  const hasReviews = rows.some(row => row.system.standing !== undefined)
  const hasTasks = rows.some(row => row.system.tasks !== undefined)
  const today = followUpDay(new Date(portfolio.at))
  const inWindow = (task: OpenTask) => issue !== 'Overdue follow-ups' || task.due < today
  const matchesTask = (task: OpenTask) => (!taskOwner || task.owner.trim() === taskOwner) && inWindow(task)
  const candidates = useMemo(() => rows.filter(({ system, flags }) =>
    (!issue || Object.entries(flags).some(([kind, active]) => kind === issue && active)) &&
    (!policy || system.drawings.some(d => d.policies.some(p => JSON.stringify([p.id, p.version]) === policy) !== missing)) &&
    [system.name, system.owner, ...(system.tasks ?? []).map(task => task.owner), ...system.drawings.flatMap(d => [d.name, ...d.controls.flatMap(c => [c.owner ?? '', c.check])])].some(text => text.toLowerCase().includes(words))), [rows, issue, policy, missing, words])
  const systems = useMemo(() => candidates.map(row => row.system), [candidates])
  const shown = taskOwner ? candidates.filter(row => row.system.tasks?.some(matchesTask)) : candidates
  const count = (flag: keyof PortfolioRow['flags']) => shown.filter(row => row.flags[flag]).length
  const reviewDue = count('Review due or changed')
  const followUpGroups = useMemo(() => groupFollowUpOptions(Object.keys(rows[0]?.flags ?? {}), { planning, hasTasks, hasReviews }), [rows, planning, hasTasks, hasReviews])
  const drawings = portfolio.systems.flatMap(system => system.drawings)
  const open = async (row: PortfolioRow, diagram?: string, lens: Lens = 'questions', check?: string) => {
    if (opening) return
    setOpening(true)
    try {
      if (portfolio.workspace) {
        if (!row.system.version || !await openScannedVersion(row.system.id, row.system.version, () => live.current, diagram)) return
        if (diagram === undefined) return
      } else {
        if (!diagram) return
        await useDiagrams.getState().open(diagram, { tab: 'review', panelOpen: true, pick: null })
        if (!live.current || useDiagrams.getState().id !== diagram || useUi.getState().staleTab) return
        useUi.getState().setLibrary(false)
      }
      useUi.getState().setOverview(false)
      visitLens(lens, true)
      if (check) {
        const policy = row.system.drawings.find(d => d.id === diagram)?.policies.find(p => p.id === check.split('/')[0])
        if (policy) useUi.getState().setChecking({ diagram: useDiagrams.getState().id, version: policy.version, check })
      }
    } finally {
      if (live.current) setOpening(false)
    }
  }
  const reviewControl = (row: PortfolioRow, diagram: string, check: string) => open(row, diagram, 'questions', check)
  return (
    <div className="portfolio">
      <p className="dialog__text">{portfolio.workspace ? 'Listed links' : 'Local systems'} · {new Date(portfolio.at).toLocaleString()} · Nonempty diagrams only.</p>
      {!portfolio.complete && <p className="form__notice is-warning" role="status">Incomplete scan · {portfolio.unavailable} could not be read. The listing may have changed, or some drawings have missing data or pack warnings. Missing systems do not imply deletion. Refresh before using these totals.</p>}
      <div className="portfolio__actions" role="group" aria-label="All systems tools">
        <button className="button" type="button" aria-pressed={!planning} onClick={() => {
          if (CAPACITY_FLAGS.has(issue)) setIssue('')
          setPlanning(false)
        }}>Maintenance</button>
        <button className="button" type="button" aria-pressed={planning} onClick={() => setPlanning(true)}>Plan peak traffic</button>
        {planning && taskOwner && <button className="button" type="button" onClick={() => setTaskOwner('')}>Clear task owner · {taskOwner}</button>}
      </div>
      <div className="portfolio__fields">
        <label className="field">Find a system, owner or check
          <input type="search" name="portfolio-query" className="text-input" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <label className="field">Follow-up
          <select name="portfolio-issue" className="text-input" value={issue} onChange={event => setIssue(event.target.value)}>
            <option value="">All systems</option>
            {followUpGroups.map(group => <optgroup label={group.label} key={group.label}>
              {group.options.map(label => <option key={label}>{label}</option>)}
            </optgroup>)}
          </select>
        </label>
        {(portfolio.inventory.length > 0 || policy) && <label className="field">Applied policy
          <select name="portfolio-policy" className="text-input" value={policy} onChange={event => setPolicy(event.target.value)}>
            <option value="">Any policy or none</option>
            {portfolio.inventory.map(p => {
              const key = JSON.stringify([p.id, p.version])
              return <option value={key} key={key}>{appliedPolicyOptionLabel(p, drawings.length)}</option>
            })}
          </select>
        </label>}
      </div>
      {issue && FOLLOW_UP_NOTES[issue] && <p className="share__note">{FOLLOW_UP_NOTES[issue]}</p>}
      {policy && (
        <label><input type="checkbox" name="portfolio-missing" checked={missing} onChange={event => setMissing(event.target.checked)} /> Show systems with a diagram missing this version</label>
      )}
      {!planning && <>
        {visited && <p className="share__note is-warning" role="status">This scan predates the discussion you opened. Scan again to see any changes.</p>}
        {hasTasks && <PortfolioWorkload systems={systems.map(system =>
          issue === 'Overdue follow-ups' && system.tasks ? { ...system, tasks: system.tasks.filter(inWindow) } : system)} at={portfolio.at} selected={taskOwner} choose={setTaskOwner} />}
        {hasTasks && <TaskAgenda systems={systems} at={portfolio.at} owner={taskOwner} complete={portfolio.complete}
          overdueOnly={issue === 'Overdue follow-ups'} visit={visit} />}
        <p className="share__note">{maintenanceScopeNote(portfolio.workspace)}</p>
        <div className="portfolio__metrics" role="status">
          <span><strong>{shown.length} / {rows.length}</strong> {portfolioScopeLabel(portfolio.workspace, rows.length)}</span>
          <span><strong>{count('Blocking findings')}</strong> with blockers</span>
          <span><strong>{reviewDue}</strong> {reviewNeedLabel(reviewDue)}</span>
          <span><strong>{count('No owner')}</strong> without owner</span>
          <span><strong>{count('No applied policy')}</strong> with policy gaps</span>
          <span><strong>{count('Control review overdue')}</strong> with overdue controls</span>
        </div>
        <MaintenanceQueue rows={shown} complete={portfolio.complete} opening={opening} open={open} />
        {hasReviews && <div>
          <strong>Published version approvals</strong>
          <p className="share__note" role="status">{shown.filter(row => row.system.standing?.outcome === 'approved').length} approved · {count('Version review pending')} pending · {count('Version review requested changes')} with changes requested · {count('Version review not requested')} not requested · {count('Version review unavailable')} unavailable</p>
          {count('Reviewer access missing') > 0 && <p className="share__note is-warning">
            Reviewer access missing on {count('Reviewer access missing')} {count('Reviewer access missing') === 1 ? 'link' : 'links'}. Restore access or replace the reviewer in Version review.
          </p>}
          <p className="share__note">Approval applies only to the version shown. Diagram check dates and policy findings are tracked separately.</p>
        </div>}
        {shown.some(row => row.system.drawings.some(d => d.controls.length)) && <>
          <PolicyDeadlines rows={shown} at={portfolio.at} opening={opening} open={reviewControl} />
          <ControlWorklist rows={shown} opening={opening} open={reviewControl} />
        </>}
      </>}
      {planning && <section aria-label="Peak traffic">
        <strong>{shown.length} of {rows.length} shown · {factor}× · {valid ? count('More instances needed') + ' above target' : 'Enter a target'}</strong>
        <p className="dialog__text">Example target of 100 requests per second per instance. Replace it with a tested value for comparable services. Assumes even distribution and linear scaling. Missing or unconfirmed inputs stay unknown.</p>
        <div className="portfolio__fields">
          <label className="field">Peak multiplier
            <select name="portfolio-factor" className="text-input" value={factor} onChange={event => setFactor(Number(event.target.value))}>
              {[1, 2, 3, 5, 10].map(n => <option key={n} value={n}>{n}×</option>)}
            </select>
          </label>
          <label className="field">Target req/s per instance
            <input className="text-input" name="portfolio-limit" type="number" step="any" value={capacity} onChange={event => {
              setCapacity(event.target.value)
              const target = event.target.valueAsNumber
              if (Number.isFinite(target) && target > 0) setLastTarget(target)
            }} />
          </label>
        </div>
        {!valid && <p role="alert">Use a target greater than zero.</p>}
        <ReserveControls reserve={reserve} update={setReserve} />
        <ServiceTargets portfolio={portfolio} targets={targets} update={setTargets} />
        {valid && <TrafficPlanning reserve={reserve} shown={shown} factor={factor} limit={limit} select={setFactor} />}
        {valid && shown.map(row => (
          <section key={row.system.id}>
            <strong>{row.system.name}</strong>
            {row.flags['No recorded services'] && <p>No recorded services</p>}
            {row.system.drawings.map((d, i) => row.plans[i]?.length ? <div key={d.id}>
              <span>{d.name}</span>
              {row.plans[i]?.map((service, index) => (
                <p key={index}>{service.name} · {service.extra === undefined ? 'Load unknown' :
                  service.demand + ' req/s · ' + service.instances + ' instances · ' + service.extra + ' more at target'}{'target' in service && ` · Target ${service.target} req/s per instance`}</p>
              ))}
            </div> : null)}
          </section>
        ))}
      </section>}
      <div>
        <div className="portfolio__actions">
          <button type="button" className="button" disabled={!valid || !shown.length} onClick={() => {
            const report = portfolioReport(portfolio, shown, factor, limit, reserve)
            downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), 'system-portfolio.json')
          }}>Download shown rows</button>
        </div>
        <p className="share__note">
          {portfolioExportNote(planning, factor, lastTarget)}
          {!planning && (reserve.headroomPercent > 0 || reserve.unavailablePerService > 0) && ` Plan includes ${reserveLabel(reserve)}.`}
        </p>
      </div>
      <PortfolioComparison valid={valid} current={() => portfolioReport(portfolio, shown, factor, limit, reserve)} />
      {!shown.length && <p className="dialog__text">No matching systems.</p>}
      {!planning && shown.map(row => {
        const rowBlockers = blockerSummary(row.counts)
        return (
          <details className="portfolio__row" key={row.system.id}>
            <summary>
              <strong>{row.system.name}</strong> · {row.system.owner || 'No owner'}{row.system.version && ' · v' + row.system.version}
              <span>{questionWords(row.counts)}{rowBlockers && ' · ' + rowBlockers} · {row.system.drawings.length} {row.system.drawings.length === 1 ? 'diagram' : 'diagrams'}</span>
            </summary>
          <p className="share__note">{Object.entries(row.flags).filter(([label, active]) => active && !CAPACITY_FLAGS.has(label)).map(([label]) => label).join(' · ')}</p>
          {row.system.standing === null && <p className="share__note is-warning">Could not verify the review for this version. Scan again to check for updates.</p>}
          {row.system.standing && row.system.version && <p className="share__note">{standingText(row.system.standing, row.system.version)}</p>}
          {import.meta.env.VITE_VERSION_REVIEW === '1' && row.system.standing && row.system.version && (
            <button type="button" className="button" disabled={opening} onClick={async () => {
              const { id, version } = row.system
              if (opening || !version) return
              setOpening(true)
              try {
                await openWaitingReview({ id, version }, () => live.current)
              } finally {
                if (live.current) setOpening(false)
              }
            }}>Review published v{row.system.version}</button>
          )}
          {row.system.tasks === null && <p className="share__note is-warning">Could not read discussion tasks.</p>}
          {row.system.tasks && <div>
            <strong>{taskOwner || issue === 'Overdue follow-ups' ? 'Matching tasks' : 'Open follow-ups'} ({row.system.tasks.filter(matchesTask).length})</strong>
            {row.system.tasks.filter(matchesTask).map(({ thread, owner, due, version }, index) => <div key={thread ?? index}>
              <p>{owner} · due {due} · v{version}</p>
              <TaskDiscussion share={row.system.id} title={row.system.name} owner={owner} due={due} version={version} thread={thread} visit={visit} />
            </div>)}
          </div>}
          {row.system.drawings.map(d => {
            const drawingBlockers = blockerSummary(d.counts)
            return (
            <section key={d.id} className="portfolio__drawing">
              <strong>{d.name}</strong>
              <p>{d.review} {d.checkedAt?.slice(0, 10)} · {d.comparisonMissing ? 'Comparison unavailable' : d.checkedAt ? d.changes + ' changes since review' : 'No baseline'} · {d.decisions} active decisions</p>
              <p>{questionWords(d.counts)}{drawingBlockers && ' · ' + drawingBlockers} · {d.policyFindings} {d.policyFindings === 1 ? 'open policy finding' : 'open policy findings'} · {d.setAside} set aside</p>
              <p>{d.policies.map(p => p.id + ' v' + p.version).join(', ') || 'No applied policy'}</p>
              {Object.values(d.evidence).some(Boolean) && (
                <p>Policy records · {d.evidence.exceptions} active exceptions · {d.evidence.expired} expired · {d.evidence.reopen} decisions to revisit · {d.evidence.changeNeeded} changes requested · {d.evidence.disputed} stale or conflicting · {d.evidence.detached} detached · {d.evidence.unreadable} unreadable</p>
              )}
              {d.controls.length > 0 && (
                <details>
                  <summary>Policy checks · {d.controls.length} · {d.controls.filter(c => c.overdue).length} overdue</summary>
                  {d.controls.map(c => (
                    <p key={c.check}>
                      <strong>{c.check}</strong> · {c.owner || 'No control owner'} · {c.overdue ? 'Overdue since ' : c.reviewBy ? 'Review by ' : 'No review date'}{c.reviewBy}
                      {!c.evidenceRequested && ' · No evidence request'}
                    </p>
                  ))}
                </details>
              )}
              {d.deployment && <p>Deployment · {d.deployment.at.slice(0, 10)} · {d.deployment.unresolved} unresolved{d.deployment.partial && ' · partial snapshot'}</p>}
              {!portfolio.workspace && <button type="button" className="button" disabled={opening} onClick={() => void open(row, d.id)}>Review {d.name}</button>}
            </section>
            )
          })}
          {portfolio.workspace && <button type="button" className="button" disabled={opening} onClick={() => void open(row)}>Open copy of v{row.system.version}</button>}
        </details>
        )
      })}
    </div>
  )
}
