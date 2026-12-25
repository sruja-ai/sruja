import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import { toFlowNodes } from '../canvas/toFlow.ts'
import { clipboardText, readClipboard } from '../io/systemClipboard.ts'
import { structuralSnapshot } from '../io/reviewDelta.ts'
import { copyOf } from './clipboard.ts'
import { updateBlock } from './blockOps.ts'
import { shapeBoxOf } from './blockText.ts'
import { legendOf } from './legend.ts'
import { parseModel } from './validate.ts'

it('changes one outline without changing its review, sibling, linked target or type', async () => {
  const base = model([{ ...node('api', 'service', { instances: 2 }), opens: 'detail' }, node('peer', 'service')])
  const next = updateBlock(base, 'api', { outline: 'hexagon' })
  expect(toFlowNodes(next, new Set()).map(entry => entry.data.shape)).toEqual(['hexagon', undefined])
  expect(shapeBoxOf(next, next.nodes[0]!, [core]).shape).toBe('hexagon')
  expect(structuralSnapshot(next)).toEqual(structuralSnapshot(base))
  expect(legendOf(next, [core]).blocks.map(entry => entry.shape)).toEqual(['hexagon', undefined])
  const read = await parseModel(JSON.parse(JSON.stringify(next)), [core])
  if (!read.ok) throw new Error(read.errors.join())
  expect(read.model.nodes[0]).toMatchObject({ outline: 'hexagon', type: 'service', opens: 'detail', props: { instances: 2 } })
  expect(readClipboard(clipboardText(copyOf(next, ['api'])))?.nodes[0]).toMatchObject({ outline: 'hexagon' })
  expect(updateBlock(next, 'api', { outline: null })).toEqual(base)
})
