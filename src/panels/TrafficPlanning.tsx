import { noReserve, reserveLabel, type CapacityReserve } from '../io/capacityReserve.ts'
import { useMemo, useState } from 'react'
import type { CapacityService, Portfolio, PortfolioRow } from '../io/portfolio.ts'
import { trafficScenarios } from '../io/trafficScenarios.ts'

export function TrafficPlanning({ shown, factor, limit, select, reserve = noReserve }: {
  shown: PortfolioRow[]; factor: number; limit: number; select: (factor: number) => void; reserve?: CapacityReserve
}) {
  const systems = shown.map(row => row.system)
  const scenarios = trafficScenarios(systems, limit, undefined, reserve)
  const selected = scenarios.find(row => row.factor === factor)
  const baseline = reserve.headroomPercent || reserve.unavailablePerService ? trafficScenarios(systems, limit, [factor])[0] : null
  if (!shown.length) return <p className="share__note">No systems match the filters.</p>
  if (!scenarios.some(row => row.known || row.unknown)) return <p className="share__note">No recorded services in these systems.</p>
  return (
    <div className="traffic-plan">
      {baseline && selected && <p role="status">
        {reserveLabel(reserve)}. At {factor}× peak, {baseline.extra != null && selected.extra != null && baseline.known === selected.known
          ? `known loads need ${selected.extra} additional ${selected.extra === 1 ? 'instance' : 'instances'} with reserve and ${baseline.extra} without.`
          : 'there is no comparable total for these loads.'}
      </p>}
      <table>
        <caption>Traffic scenarios for the shown systems</caption>
        <thead>
          <tr><th scope="col">Peak</th><th scope="col">Above target</th><th scope="col">Unknown</th><th scope="col">Extra instances</th></tr>
        </thead>
        <tbody>
          {scenarios.map(row => (
            <tr key={row.factor}>
              <th scope="row">
                <button type="button" className="button" aria-label={`Use ${row.factor}× peak`} aria-pressed={row.factor === factor}
                  onClick={() => select(row.factor)}>{row.factor}×</button>
              </th>
              <td>{row.known ? `${row.aboveTarget} of ${row.known}` : '—'}</td>
              <td>{row.unknown}</td>
              <td>{row.extra === null ? 'Unknown' : row.extra}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="share__note">Extra instances cover known loads only. Each service counts once per drawing. A service drawn twice can inflate the estimate. Choose a peak to update the breakdown below.</p>
    </div>
  )
}

export function ServiceTargets({ portfolio, targets, update }: {
  portfolio: Portfolio; targets: ReadonlyMap<CapacityService, number>; update: (targets: Map<CapacityService, number>) => void
}) {
  const [filter, setFilter] = useState('')
  const [choice, setChoice] = useState('')
  const [value, setValue] = useState('')
  const options = useMemo(() => portfolio.systems.flatMap((system, systemIndex) => system.drawings.flatMap((drawing, drawingIndex) =>
    drawing.services.map((service, index) => ({
      service, label: `${system.name} / ${drawing.name} / ${service.name} (#${systemIndex + 1}.${drawingIndex + 1}.${index + 1})`,
    })))), [portfolio])
  const words = filter.trim().toLowerCase()
  const matches = options.flatMap(({ label }, index) => label.toLowerCase().includes(words) ? [index] : [])
  const selected = choice ? options[Number(choice)]?.service : undefined
  const valid = Number.isFinite(Number(value)) && Number(value) > 0
  if (!options.length) return null
  return (
    <details>
      <summary>Individual service targets ({targets.size})</summary>
      <p className="share__note">Set a measured target for a service from this scan. It replaces the shared target until you remove it, rescan or leave the portfolio. Your diagrams stay unchanged.</p>
      {options.length > 20 && <label className="field">Find a system, diagram or service
        <input type="search" className="text-input" name="traffic-filter" value={filter} onChange={event => {
          setFilter(event.target.value)
          setChoice('')
          setValue('')
        }} />
      </label>}
      {matches.length > 100 && <p className="share__note">Showing the first 100 of {matches.length} services. Search to narrow the list.</p>}
      <form className="portfolio__fields" onSubmit={event => {
        event.preventDefault()
        if (!selected || !valid) return
        update(new Map(targets).set(selected, Number(value)))
        setChoice('')
        setValue('')
      }}>
        <label className="field">Scanned service
          <select className="text-input" name="traffic-service" value={choice} onChange={event => {
            const key = event.target.value
            setChoice(key)
            setValue(key ? String(targets.get(options[Number(key)]!.service) ?? '') : '')
          }}>
            <option value="">{matches.length ? 'Choose a service' : 'No matching services'}</option>
            {matches.slice(0, 100).map(index => <option key={index} value={index}>{options[index]!.label}</option>)}
          </select>
        </label>
        <label className="field">Measured req/s per instance
          <input className="text-input" name="traffic-target" type="number" step="any" value={value} onChange={event => setValue(event.target.value)} />
        </label>
        <button type="submit" className="button" disabled={!selected || !valid}>Apply target</button>
      </form>
      {value && !valid && <p role="alert">Enter a measured target greater than zero.</p>}
      {options.map(({ service, label }, index) => targets.has(service) && (
        <div key={index} className="portfolio__workload">
          <span>{label} · {targets.get(service)} req/s per instance</span>
          <button type="button" className="button" aria-label={`Remove target for ${label}`} onClick={() => {
            const remaining = new Map(targets)
            remaining.delete(service)
            update(remaining)
            if (service === selected) setValue('')
          }}>Remove</button>
        </div>
      ))}
    </details>
  )
}
