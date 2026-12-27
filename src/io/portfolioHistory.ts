import { indexRows, type PortfolioSnapshot } from './portfolioSnapshot.ts'

type Row = PortfolioSnapshot['systems'][number]
type Series = { compared: number; affected: number[] }
export type History = {
  dates: string[]
  matched: number
  partial: boolean
  filtered: boolean
  series: Record<'blockers' | 'overdueControls' | 'expired' | 'overdueFollowUps', Series>
}

export const historyLabels = {
  blockers: 'With blockers',
  overdueControls: 'With overdue controls',
  expired: 'With expired exceptions',
  overdueFollowUps: 'With overdue tasks',
}

/** Keep each denominator fixed for the whole period, even when only a middle scan lacks data. */
export function portfolioHistory(earlier: PortfolioSnapshot[], current: PortfolioSnapshot): History | { error: string } {
  if (!earlier.length) return { error: 'Choose at least one earlier report.' }
  if (earlier.some(s => s.scope !== current.scope)) return { error: 'Choose reports from the same source.' }
  const scans = [...earlier].sort((a, b) => Date.parse(a.scannedAt) - Date.parse(b.scannedAt))
  const times = scans.map(s => Date.parse(s.scannedAt))
  if (times.some(t => !(t < Date.parse(current.scannedAt)))) return { error: 'Choose reports scanned before the current one.' }
  if (new Set(times).size !== times.length) return { error: 'Choose only one report per scan time.' }
  scans.push(current)
  const dates = scans.map(s => new Date(s.scannedAt).toISOString())
  const indexes = scans.slice(0, -1).map(s => indexRows(s.systems))
  const matches: Row[][] = []
  for (const [name, first] of indexRows(current.systems)) {
    if (!first || first.incompleteDrawing) continue
    const rows = indexes.map(index => index.get(name))
    if (rows.every((row): row is Row => !!row && !row.incompleteDrawing && row.inventory === first.inventory)) matches.push([...rows, first])
  }
  function series(read: (row: Row) => number | null | undefined): Series {
    const affected = dates.map(() => 0)
    let compared = 0
    for (const rows of matches) {
      const counts = rows.map(read)
      if (counts.some(n => n == null)) continue
      compared++
      counts.forEach((n, i) => { if (n != null && n > 0) affected[i] = (affected[i] ?? 0) + 1 })
    }
    return { compared, affected }
  }
  return {
    dates, matched: matches.length, partial: scans.some(s => !s.complete),
    filtered: scans.some(s => s.total !== s.systems.length),
    series: {
      blockers: series(r => r.blockers), overdueControls: series(r => r.overdueControls),
      expired: series(r => r.evidence?.expired), overdueFollowUps: series(r => r.overdueFollowUps),
    },
  }
}

/** Only normalized dates and aggregate counts go into the downloaded brief. */
export function historyText(history: History) {
  const lines = ['', 'HISTORY · SYSTEMS AFFECTED', 'Systems with matching inventories throughout · ' + history.matched]
  if (history.partial || history.filtered) lines.push('At least one scan is incomplete or filtered.')
  lines.push('Each measure includes only systems with data on every date.')
  for (const [i, date] of history.dates.entries()) {
    lines.push(date)
    for (const key of Object.keys(historyLabels) as (keyof typeof historyLabels)[]) {
      const { compared, affected } = history.series[key]
      lines.push(historyLabels[key] + ' · ' + (compared ? affected[i] + ' of ' + compared : 'No comparable data'))
    }
  }
  return lines.join('\n')
}
