import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { core } from '../packs/core/manifest.ts'
import { exportDiagram } from './exportFile.ts'

describe('exportDiagram', () => {
  it('throws for the animated format instead of saving pixels under the .svg name', async () => {
    const drawing = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b')])
    await expect(exportDiagram(drawing, [core], 'animated-svg', { look: 'light', scale: 1 }, 'orders')).rejects.toThrow(/animated/i)
  })
})
