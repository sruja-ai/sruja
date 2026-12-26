import { noReserve, type CapacityReserve } from './capacityReserve.ts'
import { reviewCards, sumReviewCounts } from './reviewCounts.ts'
import { sizingPlan } from './serviceSizing.ts'
export { sizingPlan } from './serviceSizing.ts'
import { readStanding, type VersionStanding } from './versionStanding.ts'
import { trafficScenarios } from './trafficScenarios.ts'
import { followUpDay } from './followUpDay.ts'
import type { OpenTask } from './openTasks.ts'
import { readPolicyRecords } from '../model/policyRecords.ts'
import { policyRecordStandings } from '../rules/policyRecordStanding.ts'
import { policiesOf } from '../model/appliedPolicies.ts'
import { isCheckedStale } from '../model/checked.ts'
import { parseIsoDate } from '../model/isoDate.ts'
import { needsConfirmation } from '../model/evidence.ts'
import type { Model } from '../model/types.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { unansweredFindings } from '../rules/answered.ts'
import { runRules } from '../rules/engine.ts'
import { readableControl } from '../rules/policyControl.ts'
import { findingKey } from '../rules/types.ts'
import { freshnessOf } from './freshness.ts'
import { portfolioPolicies } from './portfolioPolicies.ts'

type Drawing = { id: string; name: string; model: Model }
export type CapacityService = { name: string; peak?: number; instances?: number; target?: number }

type Packs = (model: Model) => readonly PackManifest[]
type Source = { standing?: VersionStanding | null; tasks?: OpenTask[] | null; id: string; name: string; version?: number; publishedAt?: string }

function review({ id, name, model }: Drawing, packs: readonly PackManifest[], now: number) {
  const fresh = freshnessOf(model, packs)
  const checked = fresh.reviewed === 'never' ? undefined : fresh.reviewed
  const checkedAt = parseIsoDate(checked?.at)
  const invalidDate = checkedAt === null || checkedAt > now
  const review = !checked ? 'Never reviewed' : invalidDate ? 'Check review date' :
    isCheckedStale(checked, now) ? 'Overdue' : 'Reviewed within 90 days'
  const findings = runRules(model, packs, { includeDismissed: true })
  const counts = reviewCards(model, findings).counts
  const dismissed = new Set(model.dismissed)
  const policies = policiesOf(model)
  const today = followUpDay(new Date(now))
  const { records, unread, warnings } = readPolicyRecords(model.policyRecords)
  const { standings, detached } = policyRecordStandings({ model, policies, records, unread, today })
  const exceptionDates = standings.flatMap(s => {
    const decision = s.decision?.record
    if ((s.standing !== 'exception' && s.standing !== 'exception expired') || decision?.decision !== 'exception') return []
    return [{ check: s.policy + '/' + s.check, until: decision.until }]
  })
  const evidence = {
    exceptions: standings.filter(s => s.standing === 'exception').length,
    expired: standings.filter(s => s.standing === 'exception expired').length,
    reopen: standings.filter(s => s.standing === 'reopened' || s.standing === 'decision unclear').length,
    changeNeeded: standings.filter(s => s.standing === 'decided' && s.decision?.record.decision === 'change needed').length,
    disputed: standings.filter(s => s.evidenceStanding === 'conflicting' || s.evidenceStanding === 'out of date').length,
    detached: detached.length, unreadable: warnings.length,
  }
  const controls = policies.flatMap(policy => policy.rules.map(rule => {
    const control = readableControl(rule.control)
    return {
      check: policy.id + '/' + rule.id, owner: control?.owner?.trim(), reviewBy: control?.reviewBy,
      overdue: Boolean(control?.reviewBy && control.reviewBy < today), evidenceRequested: Boolean(control?.evidence),
    }
  }))
  const services: CapacityService[] = model.nodes.filter(node => isKindOf(packs, node.type, 'service')).map(node => {
    const { requestsPerSecond: peak, instances } = node.props
    const unknown = ['', 'requestsPerSecond', 'instances'].some(key => {
      const evidence = node.evidence?.[key]
      return evidence && needsConfirmation(evidence)
    })
    if (unknown || typeof peak !== 'number' || !Number.isFinite(peak) || peak < 0 ||
        typeof instances !== 'number' || !Number.isSafeInteger(instances) || instances < 1) return { name: node.name }
    return { name: node.name, peak, instances }
  })
  const missingPacks = model.packs.filter(ref => !packs.some(pack => pack.id === ref.id && (!ref.version || ref.version === pack.version)))
  return {
    id, name, review, checkedAt: checked?.at, changes: fresh.changedSince,
    comparisonMissing: Boolean(fresh.baselineUnreadable || fresh.comparisonUnavailable),
    deployment: fresh.deployment && { at: fresh.deployment.at, unresolved: fresh.deployment.unresolved, partial: fresh.deployment.partial },
    services, controls, evidence, exceptionDates,
    decisions: model.decisions?.filter(d => d.status === 'accepted').length ?? 0,
    incomplete: Boolean(warnings.length || missingPacks.length || (model.policies?.length ?? 0) !== policies.length),
    policies: policies.map(({ id, version }) => ({ id, version })),
    counts,
    blockers: counts.proven + counts.unverified,
    unverified: counts.unverified,
    setAside: findings.filter(f => dismissed.has(findingKey(f))).length,
    policyFindings: unansweredFindings(model, findings).filter(f => f.packId.startsWith('policy/') && !dismissed.has(findingKey(f))).length,
  }
}

export type PortfolioDrawing = ReturnType<typeof review>
export type PortfolioSystem = Source & { root?: Pick<Drawing, 'id' | 'name'>; owner: string; drawings: PortfolioDrawing[]; incomplete: boolean }
export type Portfolio = { at: number; workspace: boolean; systems: PortfolioSystem[]; inventory: ReturnType<typeof portfolioPolicies>; complete: boolean; unavailable: number }

/** Keep only summary facts and policy definitions during a scan. Discard definitions before returning. */
export function portfolioScan(at: number, workspace: boolean) {
  const systems: PortfolioSystem[] = []
  const definitions: Pick<Model, 'policies'>[] = []
  let unavailable = 0
  return {
    skip() { unavailable++ },
    add(source: Source, root: Model, members: readonly Drawing[], packs: Packs, warnings = false) {
      const active = [...new Map(members.filter(({ model }) => model.nodes.length).map(d => [d.id, d])).values()]
      const drawings = active.map(d => review(d, packs(d.model), at))
      for (const { model } of active) definitions.push({ policies: model.policies })
      const first = members.find(d => d.model === root)
      systems.push({ ...source, ...(first && { root: { id: first.id, name: first.name } }), owner: root.about?.owner?.trim() ?? '', drawings, incomplete: warnings || !drawings.length || drawings.some(d => d.incomplete) })
    },
    finish(listed = true): Portfolio {
      return { at, workspace, systems, inventory: portfolioPolicies(definitions), unavailable,
        complete: listed && !unavailable && systems.every(system => !system.incomplete) }
    },
  }
}

// Object identity scopes overrides to a single scan, even when titles or block names repeat.
export function withServiceTargets(portfolio: Portfolio, targets: ReadonlyMap<CapacityService, number>): Portfolio {
  if (!targets.size) return portfolio
  return {
    ...portfolio,
    systems: portfolio.systems.map(system => ({
      ...system,
      drawings: system.drawings.map(drawing => ({
        ...drawing,
        services: drawing.services.map(service => targets.has(service) ? { ...service, target: targets.get(service) } : service),
      })),
    })),
  }
}

export function portfolioFacts(portfolio: Portfolio, factor: number, limit: number, reserve: CapacityReserve = noReserve) {
  const today = followUpDay(new Date(portfolio.at))
  const conflicts = new Set(portfolio.inventory.filter(p => p.conflict).map(p => JSON.stringify([p.id, p.version])))
  const versions = new Map<string, number>()
  for (const policy of portfolio.inventory) versions.set(policy.id, (versions.get(policy.id) ?? 0) + 1)
  return portfolio.systems.map(system => {
    const { drawings } = system
    const plans = drawings.map(d => sizingPlan(d, factor, limit, reserve))
    const services = plans.flat()
    const blockers = drawings.reduce((sum, d) => sum + d.blockers, 0)
    const conflict = drawings.some(d => d.policies.some(p => conflicts.has(JSON.stringify([p.id, p.version]))))
    const flags = {
      'Version review not requested': system.standing?.outcome === 'unrequested',
      'Reviewer access missing': Boolean(system.standing?.missingAccess),
      'Version review pending': system.standing?.outcome === 'waiting',
      'Version review requested changes': system.standing?.outcome === 'changes',
      'Version review unavailable': system.standing === null,
      'Version newer than approval': Boolean(system.standing?.lastApproved && system.standing.lastApproved < (system.version ?? 0)),
      'Open follow-ups': Boolean(system.tasks?.length),
      'Overdue follow-ups': Boolean(system.tasks?.some(t => t.due < today)),
      'Follow-ups unavailable': system.tasks === null,
      'Blocking findings': blockers > 0,
      'Policy definition conflict': conflict,
      'Multiple policy versions': drawings.some(d => d.policies.some(p => (versions.get(p.id) ?? 0) > 1)),
      'Active policy exception': drawings.some(d => d.evidence.exceptions),
      'Expired policy exception': drawings.some(d => d.evidence.expired),
      'Decision needs review': drawings.some(d => d.evidence.reopen || d.evidence.changeNeeded),
      'Conflicting or stale evidence': drawings.some(d => d.evidence.disputed),
      'Detached or unreadable record': drawings.some(d => d.evidence.detached || d.evidence.unreadable),
      'Control review overdue': drawings.some(d => d.controls.some(c => c.overdue)),
      'Control owner missing': drawings.some(d => d.controls.some(c => !c.owner)),
      'Control review date missing': drawings.some(d => d.controls.some(c => !c.reviewBy)),
      'Evidence request missing': drawings.some(d => d.controls.some(c => !c.evidenceRequested)),
      'Incomplete scan': system.incomplete,
      'No owner': !system.owner,
      'Review due or changed': drawings.some(d => d.review !== 'Reviewed within 90 days' || d.changes > 0 || d.comparisonMissing),
      'No applied policy': drawings.some(d => !d.policies.length),
      'Open policy findings': drawings.some(d => d.policyFindings > 0),
      'Set aside': drawings.some(d => d.setAside > 0),
      'Deployment differences': drawings.some(d => d.deployment?.unresolved),
      'Missing or partial deployment': drawings.some(d => !d.deployment || d.deployment.partial),
      'More instances needed': services.some(s => s.extra),
      'No recorded services': !services.length,
      'Unknown service load': services.some(s => s.extra === undefined),
    }
    return { system, plans, flags, blockers, ...(reserve !== noReserve && { reserve: { ...reserve } }), counts: sumReviewCounts(drawings.map(d => d.counts)) }
  }).sort((a, b) => b.blockers - a.blockers || a.system.name.localeCompare(b.system.name))
}

export type PortfolioRow = ReturnType<typeof portfolioFacts>[number]

/** Allowlist the export. No diagram bodies, comments, decision text, account tokens or team link ids. */
export function portfolioReport(portfolio: Portfolio, shown: PortfolioRow[], factor: number, limit: number, reserve: CapacityReserve = shown[0]?.reserve ?? noReserve) {
  // Keep the filtered selection and per-service overrides. Recalculate flags and plans together
  // so a different export multiplier, target or reserve cannot contradict the traffic totals.
  const systems = shown.map(row => row.system)
  const rows = portfolioFacts({ ...portfolio, systems }, factor, limit, reserve)
  return {
    blockerUnit: 'card',
    scannedAt: new Date(portfolio.at).toISOString(), scope: portfolio.workspace ? 'Listed Workspace links' : 'On this device',
    complete: portfolio.complete, unavailable: portfolio.unavailable, total: portfolio.systems.length,
    trafficScenarios: trafficScenarios(systems, limit, undefined, reserve),
    scenario: {
      peakMultiplier: factor, assumedRequestsPerSecondPerInstance: limit,
      ...(reserve.headroomPercent || reserve.unavailablePerService ? {
        reserve: { headroomPercent: reserve.headroomPercent, unavailablePerService: reserve.unavailablePerService },
      } : {}),
    },
    systems: rows.map(({ system, flags, plans }) => ({
      standing: system.standing === undefined ? undefined : readStanding(system.standing, system.version),
      openFollowUps: system.tasks === null ? null : system.tasks?.length,
      overdueFollowUps: system.tasks === null ? null : system.tasks?.filter(t => t.due < followUpDay(new Date(portfolio.at))).length,
      name: system.name, owner: system.owner, version: system.version, publishedAt: system.publishedAt,
      attention: Object.entries(flags).filter(([, active]) => active).map(([flag]) => flag),
      diagrams: system.drawings.map(({ id: _id, services: _services, exceptionDates: _dates, ...facts }, i) => ({ ...facts, plan: plans[i] })),
    })),
  }
}
