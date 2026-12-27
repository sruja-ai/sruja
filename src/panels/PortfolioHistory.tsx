import { useState } from 'react'
import { historyLabels, type History } from '../io/portfolioHistory.ts'

type Metric = keyof typeof historyLabels

export function PortfolioHistory({ history }: { history: History }) {
  const [metric, choose] = useState<Metric>('blockers')
  const { compared, affected } = history.series[metric]
  return <section className="portfolio-history" aria-label="Review history">
    <strong>Review history · {history.dates.length} scans</strong>
    <p>Systems matched by unique name with the same diagrams and policy checks throughout · {history.matched}</p>
    {history.partial && <p className="share__note is-warning">History includes an incomplete scan. Missing data may affect counts.</p>}
    {history.filtered && <p className="share__note is-warning">History includes filtered results. Other systems may be hidden.</p>}
    <label className="field">Systems affected
      <select name="history-metric" className="text-input" value={metric} onChange={event => choose(event.target.value as Metric)}>
        {Object.entries(historyLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <p role="status">{compared ? 'Comparing the same ' + compared + (compared === 1 ? ' system' : ' systems') + ' with data on every date.'
      : 'No comparable data for this measure across every scan.'}</p>
    {compared > 0 && <ol aria-label={historyLabels[metric]}>
      {affected.map((count, i) => <li key={history.dates[i]}>
        <time dateTime={history.dates[i]}>{history.dates[i]?.replace('T', ' ').replace('Z', ' UTC')}</time>
        <strong>{count} of {compared}</strong>
        <div aria-hidden="true"><span style={{ width: (100 * count / compared) + '%' }} /></div>
      </li>)}
    </ol>}
  </section>
}
