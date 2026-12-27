import type { CapacityReserve } from '../io/capacityReserve.ts'

export function ReserveControls({ reserve, update }: {
  reserve: CapacityReserve; update: (reserve: CapacityReserve) => void
}) {
  return <>
    <div className="portfolio__fields">
      <label className="field">Headroom per instance
        <select name="portfolio-headroom" className="text-input" value={reserve.headroomPercent}
          onChange={event => update({ ...reserve, headroomPercent: Number(event.target.value) })}>
          {[0, 10, 15, 20, 25, 30, 40, 50].map(n => <option key={n} value={n}>{n}%</option>)}
        </select>
      </label>
      <label className="field">Unavailable instances per service
        <select name="portfolio-unavailable" className="text-input" value={reserve.unavailablePerService}
          onChange={event => update({ ...reserve, unavailablePerService: Number(event.target.value) })}>
          {[0, 1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </div>
    <p className="share__note">Each remaining instance can use {100 - reserve.headroomPercent}% of its target, including individual targets.
      {' '}Allow for unavailable instances only where demand is positive. Leave both at zero if your targets already include these margins.</p>
  </>
}
