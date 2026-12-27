import { expect, it } from 'vitest'
import { readPortfolioSnapshot } from './portfolioSnapshot.ts'
import { historyText, portfolioHistory } from './portfolioHistory.ts'

function snapshot(day: number, incomplete = false, empty = false) {
  const scan = readPortfolioSnapshot({
    scannedAt: '2026-10-0' + day + 'T07:00:00Z', scope: 'On this device', total: 1, complete: !incomplete,
    systems: [{ name: 'PrivateShop', owner: 'PrivateOwner', diagrams: empty ? [] : [{
      name: 'PrivateFlow', policies: [], controls: [], blockers: 1, unverified: 0, policyFindings: 0, setAside: 0, incomplete,
    }] }],
  })
  if (!scan) throw new Error('Unreadable fixture')
  return scan
}

it('omits an incomplete drawing or empty inventory from all history dates', () => {
  expect(portfolioHistory([snapshot(1), snapshot(2, true)], snapshot(3))).toMatchObject({ matched: 0, partial: true })
  expect(portfolioHistory([snapshot(1, false, true)], snapshot(2, false, true))).toMatchObject({ matched: 0 })
})

it('writes only dates and aggregate data, distinguishing a zero from an unavailable count', () => {
  const result = portfolioHistory([snapshot(2), snapshot(1)], snapshot(3))
  if ('error' in result) throw new Error(result.error)
  const summary = historyText(result)
  expect(summary).not.toContain('Private')
  expect(summary).toContain('With overdue controls · 0 of 1')
  expect(summary).toContain('With overdue tasks · No comparable data')
  expect(summary.match(/With blockers · 1 of 1/g)).toHaveLength(3)
  expect(summary.indexOf('2026-10-01')).toBeLessThan(summary.indexOf('2026-10-02'))
})
