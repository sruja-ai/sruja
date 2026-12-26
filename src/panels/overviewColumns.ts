import { type ContextParticipant, type ContextRelation } from './systemOverview.ts'
import { COLUMN_OF, INDIRECT_COLUMN, MAX_ORDER_SWEEPS } from './overviewGeometry.ts'

// Bidirectional barycenter ordering sweep with stable tie-breaking and crossing minimization.
export function orderedColumns(participants: readonly ContextParticipant[], relations: readonly ContextRelation[]) {
  const columns: ContextParticipant[][] = [[], [], [], [], []]
  for (const one of participants) {
    const column = one.indirect && one.role === 'external' ? INDIRECT_COLUMN : COLUMN_OF[one.role]
    columns[column]!.push(one)
  }
  const active = columns.filter((column) => column.length > 0)
  if (active.length <= 1) return active

  const columnOf = new Map<string, number>()
  active.forEach((column, col) => {
    for (const one of column) columnOf.set(one.id, col)
  })

  const neighbours = new Map<string, string[]>()
  const seen = new Map<string, Set<string>>()
  for (const one of participants) {
    neighbours.set(one.id, [])
    seen.set(one.id, new Set())
  }
  const crossRelations: ContextRelation[] = []
  for (const relation of relations) {
    const fromCol = columnOf.get(relation.from)
    const toCol = columnOf.get(relation.to)
    if (fromCol === undefined || toCol === undefined || fromCol === toCol) continue
    crossRelations.push(relation)
    if (!seen.get(relation.from)!.has(relation.to)) {
      seen.get(relation.from)!.add(relation.to)
      neighbours.get(relation.from)!.push(relation.to)
    }
    if (!seen.get(relation.to)!.has(relation.from)) {
      seen.get(relation.to)!.add(relation.from)
      neighbours.get(relation.to)!.push(relation.from)
    }
  }
  if (crossRelations.length === 0) return active

  const currentNormPos = () => {
    const pos = new Map<string, number>()
    for (const column of active) {
      column.forEach((one, index) => pos.set(one.id, (index + 0.5) / column.length))
    }
    return pos
  }

  const measure = () => {
    const pos = currentNormPos()
    let crossings = 0
    let span = 0
    for (let i = 0; i < crossRelations.length; i++) {
      const e1 = crossRelations[i]!
      const c1a = columnOf.get(e1.from)!
      const c1b = columnOf.get(e1.to)!
      const l1 = Math.min(c1a, c1b)
      const r1 = Math.max(c1a, c1b)
      const u1 = c1a < c1b ? pos.get(e1.from)! : pos.get(e1.to)!
      const v1 = c1a < c1b ? pos.get(e1.to)! : pos.get(e1.from)!
      span += Math.abs(u1 - v1)
      for (let j = i + 1; j < crossRelations.length; j++) {
        const e2 = crossRelations[j]!
        const c2a = columnOf.get(e2.from)!
        const c2b = columnOf.get(e2.to)!
        const l2 = Math.min(c2a, c2b)
        const r2 = Math.max(c2a, c2b)
        if (l1 !== l2 || r1 !== r2) continue
        const u2 = c2a < c2b ? pos.get(e2.from)! : pos.get(e2.to)!
        const v2 = c2a < c2b ? pos.get(e2.to)! : pos.get(e2.from)!
        if ((u1 - u2) * (v1 - v2) < 0) crossings += 1
      }
    }
    return { crossings, span }
  }

  const sweepColumn = (col: number, dir: 1 | -1): boolean => {
    const column = active[col]!
    if (column.length <= 1) return false
    const pos = currentNormPos()
    const scored = column.map((one, index) => {
      const ranks: number[] = []
      for (const otherId of neighbours.get(one.id)!) {
        const otherCol = columnOf.get(otherId)!
        if ((dir > 0 && otherCol < col) || (dir < 0 && otherCol > col)) {
          ranks.push(pos.get(otherId)!)
        }
      }
      const score = ranks.length > 0 ? ranks.reduce((a, b) => a + b, 0) / ranks.length : (index + 0.5) / column.length
      return { one, index, score }
    })
    scored.sort((a, b) => a.score - b.score || a.index - b.index)
    let changed = false
    for (let i = 0; i < column.length; i++) {
      if (column[i] !== scored[i]!.one) changed = true
      column[i] = scored[i]!.one
    }
    return changed
  }

  let best = active.map((column) => [...column])
  let bestScore = measure()

  const consider = () => {
    const score = measure()
    if (score.crossings < bestScore.crossings || (score.crossings === bestScore.crossings && score.span < bestScore.span - 1e-9)) {
      bestScore = score
      best = active.map((column) => [...column])
    }
  }

  for (let round = 0; round < MAX_ORDER_SWEEPS; round++) {
    let changed = false
    for (let col = 1; col < active.length; col++) {
      if (sweepColumn(col, 1)) changed = true
    }
    consider()
    for (let col = active.length - 2; col >= 0; col--) {
      if (sweepColumn(col, -1)) changed = true
    }
    consider()
    if (!changed) break
  }

  return best
}
