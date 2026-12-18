import { expect, it } from 'vitest'
import { contextLayoutOf, contextLayoutVerticalOf } from './overviewLayout.ts'
import type { ContextParticipant } from './systemOverview.ts'

function participant(id: string, role: ContextParticipant['role']): ContextParticipant {
  return { id, name: id, role, typeLabel: null, indirect: false, unconnected: false, target: null }
}
const people = [participant('a', 'person'), participant('b', 'person'), participant('x', 'client'), participant('y', 'client')]
const joins = [
  { id: 'ay', from: 'a', to: 'y', label: '' },
  { id: 'bx', from: 'b', to: 'x', label: '' },
]

for (const layout of [contextLayoutOf, contextLayoutVerticalOf]) {
  it(layout.name + ' orders neighbours together', () => {
    const ids = layout(people, joins, 320).nodes.map((node) => node.id)
    expect(ids.indexOf('a') < ids.indexOf('b')).toBe(ids.indexOf('y') < ids.indexOf('x'))
  })
  it(layout.name + ' bends opposite directions apart', () => {
    const { edges } = layout([people[0]!, people[3]!], [joins[0]!, { id: 'ya', from: 'y', to: 'a', label: '' }], 320)
    const [a, b] = edges.map((edge) => {
      const [start, end] = edge.points
      const control = edge.control!
      return { x: (start!.x + 2 * control.x + end!.x) / 4, y: (start!.y + 2 * control.y + end!.y) / 4 }
    })
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(32)
  })
}
