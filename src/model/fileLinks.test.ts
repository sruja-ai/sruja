import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { sharedModel } from './sharedModel.ts'
import { fileChoices, fileLinks, withFileLinks } from './fileLinks.ts'

const tracker = { url: 'https://work.internal/Change?area=Payments#api', label: 'Change' }
const links = [tracker, { url: 'https://private.example/item', label: 'Private' }]
const drawing = {
  ...model([{ ...node('api', 'service'), externalLinks: links }, node('db', 'database')], [{ ...edge('api', 'db'), externalLinks: [tracker] }]),
  externalLinks: [tracker],
  flows: [{ id: 'api', name: 'Payment', steps: [], externalLinks: [tracker] }],
}

it('keeps only the chosen association even with repeated URLs and IDs across diagrams', () => {
  const choices = fileLinks('a', drawing)
  expect(choices).toHaveLength(5)
  const selected = new Set([choices.find(item => item.target.kind === 'block' && item.url === tracker.url)!.key])
  const copy = withFileLinks('a', drawing, selected)
  expect(copy.nodes[0]?.externalLinks).toEqual([tracker])
  expect(copy.externalLinks).toBeUndefined()
  expect(copy.edges[0]?.externalLinks).toBeUndefined()
  expect(copy.flows?.[0]?.externalLinks).toBeUndefined()
  expect(withFileLinks('b', drawing, selected)).toEqual(sharedModel(drawing, false))
  expect(drawing.nodes[0]?.externalLinks).toHaveLength(2)
  expect(JSON.stringify(sharedModel(drawing, true, 'workspace'))).not.toContain('internal')
})

it('never carries a changed label, a changed address or unseen extension fields', () => {
  const selected = new Set(fileLinks('a', drawing).map(item => item.key))
  const edited = { ...drawing, externalLinks: [{ ...tracker, label: 'secret' }, { url: 'https://other.example/' }] }
  expect(withFileLinks('a', edited, selected).externalLinks).toBeUndefined()
  const extended = { ...tracker, hidden: 'secret' }
  expect(withFileLinks('a', { ...drawing, externalLinks: [extended] }, selected).externalLinks).toEqual([tracker])
  expect(withFileLinks('a', drawing, new Set())).toEqual(sharedModel(drawing, false))
})

it('distinguishes identical attachments on same-named drawings and excludes concern sources', () => {
  const concern = { category: 'Cost', status: 'Observed', impact: 'Spend doubled', source: 'https://secret.example/' } as const
  const onlyEvidence = { ...model([]), concerns: [concern] }
  const item = { name: 'Checkout', model: { ...onlyEvidence, externalLinks: [tracker] } }
  expect(fileChoices([{ ...item, id: 'a', model: onlyEvidence }])).toEqual([])
  const choices = fileChoices([{ ...item, id: 'a' }, { ...item, id: 'b' }])
  expect(choices.map(choice => choice.diagram)).toEqual(['Checkout (a)', 'Checkout (b)'])
  const selected = new Set([choices[1]!.key])
  expect(withFileLinks('a', item.model, selected).externalLinks).toBeUndefined()
  const copy = withFileLinks('b', item.model, selected)
  expect(copy.externalLinks).toEqual([tracker])
  expect(JSON.stringify(copy)).not.toContain('secret.example')
})

it('shows an ID only for places that would otherwise read the same', () => {
  const block = (id: string, name: string) => ({ ...node(id, 'service'), name, externalLinks: [tracker] })
  const named = { ...model([block('a1', 'Payments'), block('a2', 'Payments'), block('a3', 'Refunds'), block('a4', '')]), externalLinks: links }
  expect(fileChoices([{ id: 'd', name: 'Checkout', model: named }]).map(choice => choice.place))
    .toEqual(['Diagram', 'Diagram', 'Block · Payments (a1)', 'Block · Payments (a2)', 'Block · Refunds', 'Block · a4'])
})
