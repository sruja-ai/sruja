import { expect, test } from 'vitest'
import { localFlow } from './localFlow.ts'

test('local chat joins flows without mutating earlier turns or assuming calls', () => {
  const first = localFlow('Web -> Orders API → Postgres')!
  const next = localFlow('orders api → Queue', first)!
  expect(first.blocks.map(block => block.type)).toEqual(['client', 'service', 'database'])
  expect(first.connections).toHaveLength(2)
  expect(next.blocks).toHaveLength(4)
  expect(next.connections[2]).toEqual({ from: first.blocks[1]!.id, to: next.blocks[3]!.id, interaction: 'unspecified' })
  expect(localFlow('Web → Orders API', next)).toBeNull()
})

test('local chat rejects unsupported input and bounds the combined diagram', () => {
  for (const input of ['Draw a store', 'App →', 'App → app', 'A → B\nC', 'a'.repeat(81) + ' → db']) expect(localFlow(input)).toBeNull()
  const full = localFlow(Array.from({ length: 16 }, (_, i) => String(i)).join('->'))!
  expect(localFlow('0 → cache', full)).toBeNull()
})
