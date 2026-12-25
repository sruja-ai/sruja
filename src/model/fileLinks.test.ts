import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { sharedModel } from './sharedModel.ts'
import { fileLinks, withFileLinks } from './fileLinks.ts'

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
