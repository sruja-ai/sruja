import { expect, it } from 'vitest'
import { blockLibraryOf, parseBlockLibrary } from '../model/blockLibrary.ts'
import { applyBlockLibrary, planBlockLibrary } from '../model/blockLibraryPlan.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { core } from '../packs/core/manifest.ts'
import { createRegistry } from '../packs/registry.ts'
import { draftOf, entryOf, freshDraft } from '../panels/customBlockDraft.ts'
import { defineBlockType } from '../model/ops.ts'
import { model, node } from '../testing/fixtures.ts'
import { parseDrawing } from './parseDrawing.ts'
import { decryptShare, encryptShare } from './shareCrypto.ts'
import { linkTo, sharedLinkIn } from './share.ts'

const registry = createRegistry([])
const ledger = { type: 'ledger', label: 'Ledger', colour: '#0e9f8a', category: 'Data', extends: 'database' }
const drawing = model([node('ledger', 'ledger')])
const blank = model([])
const details = { id: 'team', name: 'Team', version: '1' }
const shapes = ['card', 'cylinder', 'hexagon', 'pill', 'document'] as const

it.each(shapes)('keeps %s through the editor draft, a library and a share link', async (shape) => {
  const edited = entryOf({ ...freshDraft(), label: ledger.label, shape }, { defined: [], packs: [core], nodes: [] })
  expect(edited).toMatchObject({ ok: true })
  if (!edited.ok) throw new Error('The type could not be written.')
  expect(edited.entry).not.toHaveProperty('shape')
  const entry: PaletteEntry = ledger
  const libraryEntry = { ...entry, ...(shape === 'card' ? {} : { shape }) }
  const drawn = defineBlockType(drawing, entry, shape).model
  const blockShapes = shape === 'card' ? undefined : { ledger: shape }
  expect(draftOf(entry, drawn.blockShapes?.ledger).shape).toEqual(blockShapes?.ledger)

  const library = await blockLibraryOf(drawn, details)
  expect(library).toMatchObject({ ok: true, library: { blocks: [libraryEntry] } })
  if (!library.ok) throw new Error(library.errors.join('\n'))
  const read = await parseBlockLibrary(JSON.parse(JSON.stringify(library.library)))
  expect(read).toEqual(library)
  const imported = applyBlockLibrary(blank, planBlockLibrary(blank, library.library, [core]))
  expect(imported.blocks).toEqual([entry])
  expect(imported.blockShapes).toEqual(blockShapes)

  const sealed = await encryptShare(new TextEncoder().encode(JSON.stringify(drawn)))
  const url = linkTo('https://example.com', { id: 'abcdefghijklmnop', key: sealed.key })
  const link = sharedLinkIn(new URL(url).hash)
  const opened = await decryptShare(sealed.bytes, link?.key ?? '')
  if (!opened.ok) throw new Error('The link could not be opened.')
  expect(await parseDrawing(new TextDecoder().decode(opened.plain), registry)).toMatchObject({ ok: true, model: { blocks: [entry] } })
})

it('names a shape update and rejects a shape the library does not know', async () => {
  const previous = { schemaVersion: 1 as const, ...details, blocks: [ledger] }
  const drawn = applyBlockLibrary(drawing, planBlockLibrary(drawing, previous, [core]))
  const next = { ...previous, version: '2', blocks: [{ ...ledger, shape: 'pill' }] }
  expect(planBlockLibrary(drawn, next, [core]).changes[0]).toMatchObject({ status: 'changed', details: ['shape: card → pill'] })
  expect(await parseBlockLibrary({ ...next, blocks: [{ ...ledger, shape: 'future' }] })).toEqual({
    ok: false, errors: [expect.stringMatching(/^blocks\[0\]\.shape:/)],
  })
})

it('updates a library shape in both directions and protects an edited outline', () => {
  const first = { schemaVersion: 1 as const, ...details, blocks: [{ ...ledger, shape: 'pill' as const }] }
  const second = { ...first, version: '2', blocks: [ledger] }
  const imported = applyBlockLibrary(blank, planBlockLibrary(blank, first, [core]))
  expect(imported.blockShapes).toEqual({ ledger: 'pill' })
  const edited = { ...imported, blockShapes: { ledger: 'hexagon' } }
  expect(planBlockLibrary(edited, second, [core]).changes[0]?.status).toBe('conflict')
  const updated = applyBlockLibrary(imported, planBlockLibrary(imported, second, [core]))
  expect(updated.blockShapes).toBeUndefined()
  expect(applyBlockLibrary(updated, planBlockLibrary(updated, first, [core])).blockShapes).toEqual({ ledger: 'pill' })
})

it('compares and refuses an unknown shape that is nested very deep', async () => {
  const library = { schemaVersion: 1 as const, ...details, blocks: [ledger] }
  const imported = applyBlockLibrary(blank, planBlockLibrary(blank, library, [core]))
  const deep = { ...imported, blockShapes: { ledger: JSON.parse('['.repeat(5000) + ']'.repeat(5000)) } }
  expect(planBlockLibrary(deep, library, [core]).changes[0]?.status).toBe('conflict')
  expect(await blockLibraryOf(deep, details)).toMatchObject({ ok: false, errors: [expect.stringMatching(/^blocks\[0\]\.shape:/)] })
})
