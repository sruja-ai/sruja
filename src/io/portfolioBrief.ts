import { reserveLabel } from './capacityReserve.ts'
import type { portfolioReport, PortfolioRow } from './portfolio.ts'
import type { comparePortfolio, PortfolioSnapshot } from './portfolioSnapshot.ts'

type Report = ReturnType<typeof portfolioReport>
type Comparison = ReturnType<typeof comparePortfolio>
type Flag = keyof PortfolioRow['flags']

const counted = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** Only fixed wording, dates and numeric summaries leave this projection.
 * Never interpolate a row label, search term, attention string or comparison detail.
 */
export function portfolioBrief(report: Report, earlier: PortfolioSnapshot | null, result: Comparison | null) {
  const { systems, total, complete, unavailable, scenario } = report
  const size = systems.length
  const affected = (...flags: Flag[]) => systems.filter(s => flags.some(f => s.attention.includes(f))).length
  const lines = [
    'SYSTEM PORTFOLIO REVIEW',
    new Date(report.scannedAt).toISOString(),
    (report.scope === 'Listed Workspace links' ? 'Visible directory links' : 'Local systems') + ' · ' + size + ' of ' + counted(total, 'scanned row') + ' selected',
  ]
  if (!complete) lines.push('Incomplete scan · ' + unavailable + ' unavailable. Confirm coverage before acting on totals.')
  if (size !== total) lines.push('Filtered selection. Counts apply only to the selected rows.')
  if (!size) return [...lines, 'No systems selected.'].join('\n')
  if (earlier && result) {
    lines.push('', 'CHANGE SINCE ' + new Date(earlier.scannedAt).toISOString())
    if ('error' in result) lines.push('Comparison unavailable. Check the source and scan dates.')
    else {
      const { trend, matched } = result
      lines.push(counted(matched, 'unique name match', 'unique name matches') + ' · ' + result.changes.length + ' with recorded changes')
      if (result.partial || result.filtered) lines.push('At least one report is incomplete or filtered.')
      lines.push('Counts below include only matching diagram and policy inventories with data in both reports.')
      const change = (label: string, row: typeof trend.blockers) => label + ' · ' + (row.compared
        ? row.before + ' → ' + row.after + ' of ' + row.compared + ' compared' : 'No comparable data')
      lines.push(change('With blockers', trend.blockers), change('With overdue controls', trend.overdueControls),
        change('With expired exceptions', trend.expired), change('With overdue tasks', trend.overdueFollowUps))
    }
  }
  const tasks = systems.filter(s => s.openFollowUps != null)
  const approvals = systems.filter(s => s.standing != null)
  lines.push('', 'CURRENT SYSTEMS · COUNTS CAN OVERLAP',
    affected('No owner') + ' without an owner · ' + affected('Review due or changed') + ' due for review',
    affected('Blocking findings') + ' with blockers, including answered and set-aside findings',
    affected('Deployment differences') + ' with deployment differences · ' + affected('Missing or partial deployment') + ' with missing or partial deployment data',
    affected('No applied policy') + ' with policy gaps · ' + affected('Policy definition conflict') + ' with conflicting policy definitions',
    affected('Control review overdue') + ' with overdue controls · ' + affected('Expired policy exception') + ' with expired exceptions',
    affected('Control owner missing', 'Control review date missing', 'Evidence request missing') + ' missing a control owner, review date or evidence request',
    affected('Decision needs review', 'Conflicting or stale evidence', 'Detached or unreadable record') + ' with policy decisions or evidence to revisit')
  if (report.scope === 'Listed Workspace links') {
    lines.push('', 'PUBLISHED VERSIONS AND WORK',
      'Approval data available for ' + approvals.length + ' of ' + counted(size, 'link'),
      'Task data available for ' + tasks.length + ' of ' + counted(size, 'link'))
    if (approvals.length) lines.push(approvals.filter(s => s.standing?.outcome === 'approved').length + ' approved · ' +
      affected('Version review pending') + ' pending · ' + affected('Version review requested changes') + ' with changes requested · ' +
      affected('Version review not requested') + ' without a request')
    if (tasks.length) lines.push(counted(tasks.reduce((n, s) => n + (s.openFollowUps ?? 0), 0), 'open task') + ' · ' +
      tasks.reduce((n, s) => n + (s.overdueFollowUps ?? 0), 0) + ' overdue')
  }
  const peak = report.trafficScenarios.find(s => s.factor === scenario.peakMultiplier)
  lines.push('', 'CAPACITY AT ' + scenario.peakMultiplier + '× PEAK')
  if (scenario.reserve) lines.push(reserveLabel(scenario.reserve))
  if (peak && peak.known + peak.unknown) {
    const overrides = systems.flatMap(s => s.diagrams).flatMap(d => d.plan ?? []).filter(p => 'target' in p).length
    lines.push('Default target ' + scenario.assumedRequestsPerSecondPerInstance + ' req/s per instance · ' + counted(overrides, 'individual target'),
      counted(peak.known, 'service entry', 'service entries') + ' sized · ' + peak.unknown + ' unknown · ' + peak.aboveTarget + ' above target',
      peak.extra === null ? 'Additional instances unknown.' : counted(peak.extra, 'additional instance') + ' for sized entries only.',
      'Assumes even load. Check for duplicate services across diagrams before budgeting.')
  } else lines.push('No recorded services.')
  const actions = [
    !complete && 'Refresh the incomplete scan.',
    affected('No owner') && 'Assign system owners.',
    affected('Review due or changed') && 'Schedule reviews for changed or overdue systems.',
    affected('No applied policy', 'Control owner missing', 'Control review date missing', 'Evidence request missing') && 'Confirm policy coverage and assign missing control details.',
    affected('Blocking findings', 'Deployment differences') && 'Review blockers and deployment differences with engineering.',
    affected('Control review overdue', 'Expired policy exception', 'Policy definition conflict', 'Decision needs review') && 'Ask policy owners to review overdue checks, exceptions and decisions.',
    affected('Reviewer access missing') && 'Restore access or replace reviewers on ' + counted(affected('Reviewer access missing'), 'link') + '.',
    affected('Overdue follow-ups', 'Version review requested changes') && 'Confirm outstanding fixes and verification dates.',
    affected('More instances needed', 'Unknown service load') && 'Validate service targets and missing load estimates with SRE.',
  ].filter(Boolean)
  if (actions.length) lines.push('', 'SUGGESTED NEXT STEPS', ...actions.map(a => '• ' + a))
  return lines.join('\n')
}
