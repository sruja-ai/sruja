import { useState } from 'react'
import { needsConfirmation } from '../model/evidence.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { defaultsOfNode } from '../packs/properties.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'

type Design = { model: Model; packs: readonly PackManifest[] }

function sizing(node: ModelNode, packs: readonly PackManifest[]) {
  const rate = node.props.requestsPerSecond
  const instances = node.props.instances ?? defaultsOfNode(packs, node.type).instances
  const guessed = ['', 'requestsPerSecond', 'instances'].some(key => {
    const source = node.evidence?.[key]
    return source && needsConfirmation(source)
  })
  return {
    rate: typeof rate === 'number' && rate >= 0 ? rate : undefined,
    instances: typeof instances === 'number' && instances > 0 ? instances : undefined,
    assumed: node.props.instances == null,
    guessed,
  }
}

function services({ model, packs }: Design) {
  return new Map(model.nodes.filter(node => isKindOf(packs, node.type, 'service')).map(node => [node.id, { name: node.name, ...sizing(node, packs) }]))
}

type Service = ReturnType<typeof sizing> & { name: string }
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 })

function Load({ service, factor }: { service?: Service; factor: number }) {
  if (!service) return <td>Absent</td>
  const { rate, instances, assumed, guessed } = service
  const peak = rate === undefined ? undefined : rate * factor
  return (
    <td>
      <strong>{peak === undefined || !instances ? 'Unknown' : number.format(peak / instances)} req/s per instance</strong>
      <div>{peak === undefined ? 'Peak unknown' : number.format(peak) + ' req/s'} · {instances ?? 'Unknown'} {instances === 1 ? 'instance' : 'instances'}{assumed && ' (default)'}</div>
      {guessed && <div>Needs confirmation</div>}
    </td>
  )
}

/** Keep the scenario local. Applying the same factor to both peaks preserves like-for-like comparisons. */
export function CapacityComparison({ current, proposed, name }: { current: Design; proposed: Design; name: string }) {
  const [factor, setFactor] = useState(1)
  const before = services(current)
  const after = services(proposed)
  const ids = [...new Set([...before.keys(), ...after.keys()])].filter(id => before.get(id)?.rate !== undefined || after.get(id)?.rate !== undefined)
  if (!ids.length) return null
  return (
    <section className="compare__group" aria-label="Service capacity">
      <h3 className="compare__group-title">Service capacity</h3>
      <label>Peak traffic multiplier{' '}
        <select name="peak-multiplier" value={factor} onChange={event => setFactor(Number(event.target.value))}>
          {[1, 2, 5, 10].map(value => <option key={value} value={value}>{value}×</option>)}
        </select>
      </label>
      <p className="compare__about">Assumes even traffic distribution and fixed instance counts. Estimates use each service’s recorded peak. They do not measure safe throughput or change the diagrams.</p>
      <div className="capacity-comparison" tabIndex={0} role="region" aria-label="Peak load by service">
        <table>
          <thead><tr><th scope="col">Service</th><th scope="col">This diagram</th><th scope="col">{name}</th></tr></thead>
          <tbody>{ids.map(id => (
            <tr key={id}>
              <th scope="row">{after.get(id)?.name ?? before.get(id)?.name}</th>
              <Load service={before.get(id)} factor={factor} />
              <Load service={after.get(id)} factor={factor} />
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  )
}
