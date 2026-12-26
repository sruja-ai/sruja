import { expect, it } from 'vitest'
import type { ContextParticipant, SystemContext } from './systemOverview.ts'
import { contextCardsOf } from './contextCardsOf.ts'

function participant(id: string, role: ContextParticipant['role'] = 'external'): ContextParticipant {
  return { id, name: id, role, indirect: false, unconnected: false, typeLabel: null, target: { diagramId: 'main', blockId: id } }
}

function context(participants: ContextParticipant[], links: [string, string, string][]): SystemContext {
  return { participants, authored: true, unshown: [], relations: links.map(([from, to, label], id) => ({ id: String(id), from, to, label })) }
}

it('keeps skip endpoints across a folded checkout and all links of a bank chain', () => {
  const source = context([
    participant('buyer', 'person'), participant('checkout', 'client'), participant('shop'),
    participant('API', 'system'), participant('bank'), participant('network'), participant('issuer'),
  ], [
    ['buyer', 'checkout', 'pay'], ['checkout', 'shop', 'order'], ['shop', 'API', 'charge'],
    ['API', 'bank', 'authorise'], ['bank', 'network', 'forward'], ['network', 'issuer', 'verify'],
  ])
  const before = structuredClone(source)
  const { groups, gutters } = contextCardsOf(source)
  expect(gutters.map(edge => [edge.from, edge.to])).toEqual([['buyer', 'shop'], ['bank', 'network'], ['network', 'issuer']])
  expect(groups[0]!.cards[0]!.routes[0]?.summary).toContain('shop')
  expect(groups[2]!.cards[2]!.routes.map(route => route.endpoint)).toEqual(['From bank', 'To issuer'])
  expect(source).toEqual(before)
})

it('keeps the full 115-character phrase for inspection and each way through a client cycle', () => {
  const phrase = 'Check '.padEnd(115, 'x')
  const { groups } = contextCardsOf(context([
    participant('user', 'person'), participant('app', 'client'), participant('web', 'client'),
    participant('API', 'system'), participant('identity'),
  ], [
    ['user', 'app', phrase], ['app', 'web', ''], ['web', 'app', ''], ['web', 'identity', ''], ['app', 'API', ''],
  ]))
  expect(groups[0]!.cards[0]!.routes.map(route => route.phrase)).toEqual([phrase, phrase])
})

it('limits each group independently and counts the remaining participants', () => {
  const { groups } = contextCardsOf(context([
    ...Array.from({ length: 10 }, (_, i) => participant('person' + i, 'person')),
    participant('system', 'system'), ...Array.from({ length: 8 }, (_, i) => participant('outside' + i)),
  ], []))
  expect(groups.map(group => [group.cards.length, group.more])).toEqual([[7, 3], [1, 0], [7, 1]])
})
