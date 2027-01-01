import { describe, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { revisionDiff } from './revisionDiff.ts'
import { revisionPicture, revisionViews } from './revisionPicture.ts'

function drawing(): Model {
  return {
    ...emptyModel(),
    nodes: [
      { id: 'api', type: 'service', name: 'API', props: {} },
      { id: 'db', type: 'database', name: 'Data', props: {} },
    ],
    layout: { api: { x: 0, y: 0, w: 180, h: 90 }, db: { x: 800, y: 0, w: 180, h: 90 } },
    edges: [{ id: 'send', from: 'api', to: 'db', props: {} }],
  }
}

const viewBox = (url: string) => decodeURIComponent(url).match(/viewBox="([^"]+)"/)?.[1]

describe('revision pictures', () => {
  it('keeps a shared coordinate frame including the space left by a removal', () => {
    const before = drawing()
    const after = drawing()
    after.nodes.pop()
    after.edges = []
    const { rows } = revisionDiff(before, after)
    const left = revisionPicture(before, rows)
    const right = revisionPicture(after, rows)
    const pair = revisionViews(left, right)
    expect(viewBox(pair[0])).toEqual(viewBox(pair[1]))
    expect(decodeURIComponent(pair[0])).toContain('stroke="#be123c"')
    expect(decodeURIComponent(pair[0])).toContain('#e0{stroke:#be123c')
    expect(decodeURIComponent(pair[1])).not.toContain('#be123c')
    const zoom = revisionViews(left, right, rows[0])
    expect(viewBox(zoom[0])).toEqual(viewBox(zoom[1]))
    expect(viewBox(zoom[0])).not.toEqual(viewBox(pair[0]))
  })

  it('shows displacement even when focused on a single moved block', () => {
    const before = drawing()
    const after = drawing()
    after.layout.api!.x = 300
    const { rows } = revisionDiff(before, after)
    const pair = revisionViews(revisionPicture(before, rows), revisionPicture(after, rows), rows[0])
    expect(viewBox(pair[0])).toEqual(viewBox(pair[1]))
    const [x, , width] = viewBox(pair[0])!.split(' ').map(Number)
    expect(x).toBeLessThan(0)
    expect(x! + width!).toBeGreaterThan(480)
  })

  it('highlights a changed link by generated SVG id and uses the actual routed line', () => {
    const before = drawing()
    before.edges[0]!.id = 'a}</style><script>'
    const after = structuredClone(before)
    after.edges[0]!.label = 'Writes'
    const { rows } = revisionDiff(before, after)
    const pair = revisionViews(revisionPicture(before, rows), revisionPicture(after, rows), rows[0])
    for (const image of pair) {
      const svg = decodeURIComponent(image)
      expect(svg).toContain('#e0{stroke:#1d4ed8')
      expect(svg).toContain('class="link" id="e0"')
      expect(svg).not.toContain('<script>')
    }
  })

  it('shows additions only on the restored side, including an initially empty drawing', () => {
    const before = emptyModel()
    const after = drawing()
    const { rows } = revisionDiff(before, after)
    const pair = revisionViews(revisionPicture(before, rows), revisionPicture(after, rows))
    expect(decodeURIComponent(pair[0])).not.toContain('#047857')
    expect(decodeURIComponent(pair[1])).toContain('#e0{stroke:#047857')
  })
})
