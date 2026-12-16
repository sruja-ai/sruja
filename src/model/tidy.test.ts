import { describe, expect, it } from 'vitest'
import type { Model } from './types.ts'
import { manifest as componentDesign } from '../packs/componentDesign/manifest.ts'
import { core } from '../packs/core/manifest.ts'
import { manifest as gcpDataLake } from '../packs/gcpDataLake/manifest.ts'
import { manifest as healthcareIndia } from '../packs/healthcareIndia/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { absoluteOf, rectOf } from './groups.ts'
import { overlapsOf } from './overlaps.ts'
import { tidyDiagram } from './tidy.ts'

const ALL_PACKS: readonly PackManifest[] = [core, gcpDataLake, healthcareIndia, componentDesign]

/** A small order system, drawn askew: the three blocks sit on top of each other. */
const askew = () => {
  const m = model(
    [node('lb1', 'load-balancer'), node('svc1', 'service'), { ...node('db1', 'database'), name: 'Orders DB' }],
    [edge('lb1', 'svc1'), edge('svc1', 'db1', { interaction: 'read-write' })],
  )
  return { ...m, layout: { lb1: { x: 100, y: 100, w: 200, h: 64 }, svc1: { x: 110, y: 110, w: 200, h: 64 }, db1: { x: 120, y: 120, w: 200, h: 64 } } }
}

describe('tidying a drawing', () => {
  it('lays the blocks out left to right along their connections, with nothing on top of anything', async () => {
    const tidied = (await tidyDiagram(askew(), 'right')) as Awaited<ReturnType<typeof tidyDiagram>> & ReturnType<typeof model>

    expect(overlapsOf(tidied)).toEqual([])
    const lb = absoluteOf(tidied, 'lb1')
    const svc = absoluteOf(tidied, 'svc1')
    const db = absoluteOf(tidied, 'db1')
    expect(svc.x).toBeGreaterThan(lb.x)
    expect(db.x).toBeGreaterThan(svc.x)
  })

  // The billing fixture of the diagramming review: a service, the store it keeps, and the queue it
  // tells — both edges out of one block. The room left between the ranks must hold the two lines,
  // the words on them and the arrows, or the words and the arrows fight for the same space.
  it('leaves room enough between the ranks for the connections and the words on them', async () => {
    const billing = model(
      [node('svc', 'service'), node('db', 'database'), node('queue', 'queue')],
      [edge('svc', 'db'), edge('svc', 'queue', { interaction: 'sends' })],
    )
    for (const direction of ['right', 'down'] as const) {
      const tidied = await tidyDiagram(
        { ...billing, layout: { svc: { x: 100, y: 100, w: 180, h: 64 }, db: { x: 400, y: 60, w: 180, h: 64 }, queue: { x: 400, y: 400, w: 180, h: 64 } } },
        direction,
      )
      const across = direction === 'right' ? 'x' : 'y'
      const from = absoluteOf(tidied, 'svc')
      const others = ['db', 'queue'].map((id) => absoluteOf(tidied, id))
      // The gap from the service to what it hands work to, along the direction of the layout.
      const gap = Math.min(...others.map((one) => one[across])) - (from[across] + (direction === 'right' ? 180 : 64))
      expect(gap).toBeGreaterThanOrEqual(88)
      // The blocks of one rank, laid out side by side, keep their own air.
      if (direction === 'right') {
        const [db, queue] = others
        const theirGap = Math.max(db!.y, queue!.y) - Math.min(db!.y + 64, queue!.y + 64)
        expect(theirGap).toBeGreaterThanOrEqual(40)
      }
    }
  })

  it('lays top to bottom when that is the direction asked for', async () => {
    const tidied = (await tidyDiagram(askew(), 'down')) as Awaited<ReturnType<typeof tidyDiagram>> & ReturnType<typeof model>

    expect(overlapsOf(tidied)).toEqual([])
    const lb = absoluteOf(tidied, 'lb1')
    const svc = absoluteOf(tidied, 'svc1')
    expect(absoluteOf(tidied, 'db1').y).toBeGreaterThan(svc.y)
    expect(svc.y).toBeGreaterThan(lb.y)
  })

  it('leaves a locked block, and everything in it, where it was', async () => {
    const m = { ...askew(), nodes: askew().nodes.map((n) => (n.id === 'db1' ? { ...n, locked: true } : n)) }
    const before = m.layout['db1']

    const tidied = (await tidyDiagram(m, 'right')) as Awaited<ReturnType<typeof tidyDiagram>> & ReturnType<typeof model>

    expect(tidied.layout['db1']).toEqual(before)
    expect(overlapsOf(tidied)).toEqual([])
  })

  it('keeps a group around its members, sized to hold them, and keeps members of their band', async () => {
    const base = askew()
    const group = { ...node('grp1', 'group'), name: 'The orders zone' }
    const m: ReturnType<typeof model> = {
      ...base,
      nodes: [group, { ...base.nodes[1]!, parent: 'grp1' }, { ...base.nodes[2]!, parent: 'grp1', layer: 'storage' }, base.nodes[0]!],
      layers: [{ id: 'storage', name: 'Storage', order: 0, orientation: 'column' as const }],
    }

    const tidied = (await tidyDiagram(m, 'right')) as Awaited<ReturnType<typeof tidyDiagram>> & ReturnType<typeof model>

    // Membership and band are the drawing's, not the layout's: neither is touched.
    expect(tidied.nodes.find((n) => n.id === 'svc1')?.parent).toBe('grp1')
    expect(tidied.nodes.find((n) => n.id === 'db1')?.layer).toBe('storage')
    expect(tidied.layers).toEqual(m.layers)
    // The group still covers what it holds, with room to spare.
    const covered = rectOf(tidied, 'grp1')
    const inside = rectOf(tidied, 'svc1')
    const alsoInside = rectOf(tidied, 'db1')
    expect(covered.x).toBeLessThanOrEqual(inside.x)
    expect(covered.y).toBeLessThanOrEqual(inside.y)
    expect(covered.x + covered.w).toBeGreaterThanOrEqual(inside.x + inside.w)
    expect(covered.y + covered.h).toBeGreaterThanOrEqual(inside.y + inside.h)
    expect(covered.x + covered.w).toBeGreaterThanOrEqual(alsoInside.x + alsoInside.w)
    expect(overlapsOf(tidied)).toEqual([])
  })

  it('leaves a note where it was put', async () => {
    const base = askew()
    const m: ReturnType<typeof model> = { ...base, nodes: [...base.nodes, { ...node('note1', 'note'), name: 'Read me' }] }
    const before = m.layout['note1'] ?? { x: 0, y: 0 }

    const tidied = (await tidyDiagram(m, 'right')) as Awaited<ReturnType<typeof tidyDiagram>> & ReturnType<typeof model>

    expect(absoluteOf(tidied, 'note1')).toEqual(absoluteOf(m, 'note1'))
    expect(before).toBeDefined()
  })

  // The sweep runs the layout engine over every bundled example; under full-suite worker contention it
  // can exceed the default 5 s budget, so it carries one of its own.
  it('tidies each of the twenty examples with nothing on top of anything, and locked blocks where they were', { timeout: 30_000 }, async () => {
    const files = import.meta.glob('../../examples/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>
    const drawings = Object.entries(files).filter(([name]) => !name.endsWith('trap'))
    expect(drawings.length).toBeGreaterThanOrEqual(20)

    for (const [name, text] of drawings) {
      const { parseModel } = await import('./validate.ts')
      // A file of several diagrams holds one under each name below; every one of them is tidied.
      const parsed: unknown = JSON.parse(text)
      const bundle = (parsed as { diagrams?: { model?: unknown }[] }).diagrams
      const models = Array.isArray(bundle) ? bundle.map((entry) => entry.model) : [parsed]
      for (const [at, one] of models.entries()) {
        const where = models.length === 1 ? name : `${name}, diagram ${at + 1}`
        const opened = await parseModel(one, ALL_PACKS)
        expect(opened.ok, where).toBe(true)
        if (!opened.ok) continue
        const drawing = opened.model
        const lockedBefore = Object.fromEntries(
          drawing.nodes.filter((n) => n.locked).map((n) => [n.id, drawing.layout[n.id]]),
        )
        const parentsBefore = Object.fromEntries(drawing.nodes.map((n) => [n.id, n.parent]))
        const layersBefore = Object.fromEntries(drawing.nodes.map((n) => [n.id, n.layer]))

        const tidied = (await tidyDiagram(drawing, 'right')) as Awaited<ReturnType<typeof tidyDiagram>> & ReturnType<typeof model>

        expect(overlapsOf(tidied).length, `${where}: overlaps`).toBe(0)
        for (const [id, at] of Object.entries(lockedBefore)) {
          expect(tidied.layout[id], `${where}: locked ${id}`).toEqual(at)
        }
        for (const n of tidied.nodes) {
          expect(n.parent, `${where}: parent of ${n.id}`).toBe(parentsBefore[n.id])
          expect(n.layer, `${where}: layer of ${n.id}`).toBe(layersBefore[n.id])
        }
      }
    }
  })
})

describe('tidying with a selection', () => {
  /** web → api → db, and a spare service nothing touches. */
  const drawn = (): Model => model([node('web', 'client'), node('api', 'service'), node('db', 'database'), node('spare', 'service')], [edge('web', 'api'), edge('api', 'db')])

  it('lays out what is selected, and leaves everything else where it was', async () => {
    const drawing = drawn()
    const before = Object.fromEntries(drawing.nodes.map((n) => [n.id, drawing.layout[n.id]!]))

    const tidied = await tidyDiagram(drawing, 'right', { only: ['web', 'api', 'db'] })

    expect(tidied.layout.spare).toEqual(before.spare)
    // The selected blocks did move somewhere.
    expect(tidied.layout.api).not.toEqual(before.api)
  })

  it('keeps a selected block in its group, laying out inside it while the group stays', async () => {
    const drawing = drawn()
    const grouped: Model = {
      ...drawing,
      nodes: [{ id: 'grp1', type: 'group', name: 'Held', props: { kind: 'generic' } }, ...drawing.nodes.map((n) => ({ ...n, parent: n.id === 'spare' ? undefined : 'grp1' }))],
      layout: { ...drawing.layout, grp1: { x: 0, y: 0, w: 700, h: 500 } },
    }
    const before = Object.fromEntries(grouped.nodes.map((n) => [n.id, grouped.layout[n.id]!]))

    const tidied = await tidyDiagram(grouped, 'right', { only: ['web', 'api', 'db'] })

    // The group stands where it was, and takes only the room its members now need.
    expect(tidied.layout.grp1?.x).toBe(before.grp1?.x)
    expect(tidied.layout.grp1?.y).toBe(before.grp1?.y)
    expect(tidied.nodes.find((n) => n.id === 'api')?.parent).toBe('grp1')
    expect(tidied.layout.api).not.toEqual(before.api)
    expect(tidied.layout.web).not.toEqual(before.web)
    expect(tidied.layout.db).not.toEqual(before.db)
    // Still inside the group's frame: nothing sticks out of anything.
    const frame = tidied.layout.grp1!
    for (const id of ['web', 'api', 'db']) {
      const at = tidied.layout[id]!
      expect(at.x, id).toBeGreaterThanOrEqual(frame.x)
      expect(at.y, id).toBeGreaterThanOrEqual(frame.y)
      expect(at.x + at.w, id).toBeLessThanOrEqual(frame.x + frame.w)
      expect(at.y + at.h, id).toBeLessThanOrEqual(frame.y + frame.h)
    }
  })
})

describe('groups inside groups', () => {
  it('sizes the group inside before the group round it, so nothing sticks out of anything', async () => {
    const drawing: Model = {
      version: 1,
      nodes: [
        { id: 'outer', type: 'group', name: 'Outer', props: { kind: 'generic' } },
        { id: 'inner', type: 'group', name: 'Inner', props: { kind: 'generic' }, parent: 'outer' },
        { id: 'a', type: 'service', name: 'A', props: {}, parent: 'inner' },
        { id: 'b', type: 'service', name: 'B', props: {}, parent: 'inner' },
        { id: 'c', type: 'database', name: 'C', props: {}, parent: 'outer' },
      ],
      edges: [edge('a', 'b'), edge('a', 'c')],
      layout: {
        outer: { x: 0, y: 0, w: 700, h: 500 },
        inner: { x: 40, y: 60, w: 400, h: 300 },
        a: { x: 80, y: 100, w: 200, h: 64 },
        b: { x: 340, y: 100, w: 200, h: 64 },
        c: { x: 80, y: 380, w: 200, h: 64 },
      },
      dismissed: [],
      packs: [],
    }

    const tidied = await tidyDiagram(drawing, 'right')

    const outer = tidied.layout.outer!
    const inner = tidied.layout.inner!
    // The group inside sits wholly within the group round it, after both have been sized.
    expect(inner.x).toBeGreaterThanOrEqual(outer.x)
    expect(inner.y).toBeGreaterThanOrEqual(outer.y)
    expect(inner.x + inner.w).toBeLessThanOrEqual(outer.x + outer.w)
    expect(inner.y + inner.h).toBeLessThanOrEqual(outer.y + outer.h)
  })
})
