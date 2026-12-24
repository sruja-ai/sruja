import { expect, it } from 'vitest'
import { copyOf, pasted } from '../model/clipboard.ts'
import { defineBlockType } from '../model/ops.ts'
import { core } from '../packs/core/manifest.ts'
import { createRegistry, packsFor } from '../packs/registry.ts'
import { isKindOf } from '../packs/resolve.ts'
import { model, node } from '../testing/fixtures.ts'
import { checkedClipboard } from './clipboardDefinitions.ts'
import { clipboardText, readClipboard } from './systemClipboard.ts'

const ledger = { type: 'ledger', label: 'Ledger', colour: '#0e9f8a', category: 'Data', extends: 'database' }
const drawing = model([node('ledger', 'ledger')])
const blank = model([])

it.each(['card', 'cylinder'] as const)('brings a type drawn as a %s to a diagram that does not have it', async (shape) => {
  const drawn = defineBlockType(drawing, ledger, shape).model
  const clipboard = await checkedClipboard(readClipboard(clipboardText(copyOf(drawn, ['ledger'])))!, [core])
  const copied = pasted(clipboard, blank, [core]).model
  expect(copied.blocks).toEqual([ledger])
  expect(copied.blockShapes).toEqual(shape === 'card' ? undefined : { ledger: shape })
  expect(copied.nodes[0]?.type).toBe('ledger')
})

it('brings a block of a type that extends General, with its values and shape', async () => {
  const contract = { ...ledger, type: 'contract', label: 'Contract', extends: 'general-concept' }
  const block = node('c1', 'contract', { term: 'Annual' })
  const drawn = defineBlockType(model([block]), contract, 'document').model
  const clipboard = await checkedClipboard(readClipboard(clipboardText(copyOf(drawn, ['c1'])))!, [core])
  const copied = pasted(clipboard, blank, [core]).model
  expect(copied.blocks).toEqual([contract])
  expect(copied.blockShapes).toEqual({ contract: 'document' })
  expect(copied.nodes[0]).toMatchObject({ type: 'contract', props: { term: 'Annual' } })
  expect(isKindOf(packsFor(copied, createRegistry([])), 'contract', 'general-concept')).toBe(true)
})

it('leaves existing type meanings alone when pasting', async () => {
  const incoming = { ...drawing, blocks: [ledger], blockShapes: { ledger: 'cylinder' } }
  const clipboard = await checkedClipboard(readClipboard(clipboardText(copyOf(incoming, ['ledger'])))!, [core])
  const destination = { ...drawing, blocks: [ledger], blockShapes: { ledger: 'pill' } }
  expect(pasted(clipboard, destination, [core]).model).toMatchObject({ blocks: destination.blocks, blockShapes: destination.blockShapes })
  expect(pasted(clipboard, drawing, [core]).model.blocks).toBeUndefined()
})

it('adds the custom type a copied one extends, but not when the diagram has its own meaning for the copied one', () => {
  const base = { ...ledger, type: 'store', label: 'Store' }
  const clipboard = copyOf({ ...drawing, blocks: [{ ...ledger, extends: 'store' }, base] }, ['ledger'])
  expect(pasted(clipboard, blank, [core]).model.blocks?.map((entry) => entry.type)).toEqual(['ledger', 'store'])
  expect(pasted(clipboard, { ...blank, blocks: [ledger] }, [core]).model.blocks).toEqual([ledger])
})

it('leaves out unused definitions and colours that cannot be drawn safely from the clipboard', async () => {
  const incoming = {
    ...copyOf(drawing, ['ledger']),
    blocks: [{ ...ledger, colour: 'not-a-colour' }, { ...ledger, type: 'unrelated' }],
    blockShapes: { ledger: 'cylinder', unrelated: 'pill' },
  }
  const clipboard = await checkedClipboard(readClipboard(clipboardText(incoming))!, [core])
  const result = pasted(clipboard, blank, [core]).model
  expect(result.blocks).toBeUndefined()
  expect(result.blockShapes).toBeUndefined()
})

it('keeps unknown clipboard values under their own type ids', async () => {
  const entry = { ...ledger, type: '__proto__' }
  const drawn = defineBlockType(model([node('ledger', entry.type)]), entry, { future: null }).model
  const clip = await checkedClipboard(readClipboard(clipboardText(copyOf(drawn, ['ledger'])))!, [core])
  expect(Object.entries(pasted(clip, blank, [core]).model.blockShapes ?? {})).toEqual([['__proto__', { future: null }]])
})
