import type { ContextParticipant, ContextRelation, SystemContext } from './systemOverview.ts'
import { compactContextOf } from './overviewCompact.ts'

const headings = ['Who uses it', 'This system', 'What it relies on']
const limit = 7
const column = (one: ContextParticipant) => one.role === 'system' ? 1 : one.role === 'external' ? 2 : 0

/** The system is implicit in the headings. Name the other end of every hop that skips it. */
export function contextCardsOf(context: SystemContext) {
  const { shown } = compactContextOf(context, Infinity)
  const byId = new Map(shown.participants.map(one => [one.id, one]))
  const links = new Map<string, ContextRelation[]>()
  const gutters: ContextRelation[] = []
  for (const join of shown.relations) {
    const from = byId.get(join.from)
    const to = byId.get(join.to)
    if (!from || !to) continue
    for (const id of new Set([from.id, to.id])) {
      const list = links.get(id) ?? []
      list.push(join)
      links.set(id, list)
    }
    if (column(from) !== 1 && column(to) !== 1 && from !== to) gutters.push(join)
  }
  const groups = headings.map((title, index) => {
    const members = shown.participants.filter(one => column(one) === index)
    const cards = members.slice(0, limit).map(one => {
      const routes = (links.get(one.id) ?? []).map(join => {
        const outgoing = join.from === one.id
        const other = byId.get(outgoing ? join.to : join.from)!
        const direction = outgoing ? 'To' : 'From'
        const phrase = join.label.trim()
        const endpoint = direction + ' ' + other.name
        return { id: join.id, endpoint, phrase, summary: other.role === 'system' && phrase ? phrase : [endpoint, phrase].filter(Boolean).join(' · ') }
      })
      return { one, routes }
    })
    return { title, cards, more: members.length - cards.length }
  })
  return { groups, gutters }
}
