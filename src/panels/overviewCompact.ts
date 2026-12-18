import type { ContextRelation, SystemContext } from './systemOverview.ts'
/** The context as the first glance shows it: the system, the people and the outside dependencies,
    with the apps of the people folded into the joins they carry — a person reaches the system
    through their app, so the join is drawn from the person straight to the system, carrying the
    first hop's words, and the apps stand behind the ask that unfolds the whole context. When even
    that is more than a first glance should hold, the least-joined stand behind the same ask.
    Nothing is lost: the full, unfolded context is always one press away. */
export function compactContextOf(context: SystemContext, cap = 12): { shown: SystemContext; hidden: number } {
  const systemIds = new Set(context.participants.filter((one) => one.role === 'system').map((one) => one.id))
  const clients = new Set(context.participants.filter((one) => one.role === 'client').map((one) => one.id))
  const joins = new Map<string, ContextRelation[]>()
  for (const relation of context.relations) joins.set(relation.from, [...(joins.get(relation.from) ?? []), relation])

  // Which people reach the system through nothing but apps, and the words of their first hop.
  const reached = new Map<string, { systemId: string; label: string | null }>()
  for (const one of context.participants) {
    if (one.role !== 'person') continue
    let at = one.id
    let label: string | null = null
    const seen = new Set<string>([at])
    for (;;) {
      const onward = (joins.get(at) ?? []).filter((relation) => !seen.has(relation.to))
      const next = onward.find((relation) => systemIds.has(relation.to)) ?? onward.find((relation) => clients.has(relation.to))
      if (next === undefined) break
      label ??= next.label.trim() === '' ? null : next.label
      seen.add(next.to)
      at = next.to
      if (systemIds.has(next.to)) {
        reached.set(one.id, { systemId: at, label })
        break
      }
    }
  }

  // The apps are folded into the joins they carry, so the compact map holds no client boxes.
  const shown = context.participants.filter((one) => one.role !== 'client')
  const hidden = context.participants.length - shown.length
  const shownIds = new Set(shown.map((one) => one.id))

  const relations: ContextRelation[] = []
  const added = new Set<string>()
  const add = (from: string, to: string, label: string) => {
    const key = `${from}\n${to}\n${label}`
    if (added.has(key) || !shownIds.has(from) || !shownIds.has(to)) return
    added.add(key)
    relations.push({ id: `c${relations.length}`, from, to, label })
  }
  for (const relation of context.relations) {
    // A reaching person's join is drawn straight to the system, with the first hop's words.
    const through = reached.get(relation.from)
    if (through !== undefined && clients.has(relation.to)) {
      add(relation.from, through.systemId, through.label ?? '')
      continue
    }
    add(relation.from, relation.to, relation.label)
  }

  const compact: SystemContext = { authored: context.authored, participants: context.participants.filter((one) => shownIds.has(one.id)), relations, unshown: context.unshown }
  if (compact.participants.length <= cap) return { shown: compact, hidden }

  // More than a first glance should hold: the system, the people and the most-joined of the rest
  // stand; the least-joined wait behind the ask that unfolds them.
  const degree = new Map<string, number>()
  for (const relation of relations) {
    degree.set(relation.from, (degree.get(relation.from) ?? 0) + 1)
    degree.set(relation.to, (degree.get(relation.to) ?? 0) + 1)
  }
  const always = compact.participants.filter((one) => one.role === 'system' || one.role === 'person')
  const rest = compact.participants.filter((one) => one.role !== 'system' && one.role !== 'person').toSorted((first, second) => (degree.get(second.id) ?? 0) - (degree.get(first.id) ?? 0))
  const room = Math.max(cap - always.length, 0)
  const kept = new Set(rest.slice(0, room).map((one) => one.id))
  const trimmed: SystemContext = {
    authored: context.authored,
    participants: [...always, ...rest.filter((one) => kept.has(one.id))],
    relations: relations.filter((relation) => kept.has(relation.from) && kept.has(relation.to)),
    unshown: context.unshown,
  }
  return { shown: trimmed, hidden: hidden + rest.length - kept.size }
}
