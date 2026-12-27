import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { blockCaption } from './blockCaption.ts'
import type { ModelNode } from './types.ts'

const caption = (over: Partial<ModelNode>, size = { w: 240, h: 110 }) =>
  blockCaption([core], { id: 'db', type: 'database', name: 'Orders', props: {}, ...over }, size).text

it('shows the first sentence of the notes, then entered settings, then the type', () => {
  expect(caption({ notes: 'Keeps every order. Copied nightly.', props: { replicas: 2 } })).toBe('Keeps every order')
  expect(caption({ notes: 'Holds records, e.g. orders. More here.' })).toBe('Holds records, e.g. orders')
  expect(caption({ props: { replicas: 2 } })).toBe('2 replicas')
  expect(caption({})).toBe('Database')
  expect(caption({ name: 'database' })).toBe('')
})

it('skips notes that do not fit rather than cutting them or growing the block', () => {
  const notes = 'Keeps every order that each customer has ever placed with any of the shops.'
  expect(caption({ notes }, { w: 200, h: 64 })).toBe('Database')
  expect(caption({}, { w: 200, h: 50 })).toBe('')
})
