import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { STALE_AFTER_MS } from '../model/checked.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node, stored } from '../testing/fixtures.ts'
import { dossierOf } from './dossier.ts'
import { attentionOf, reasonWords } from './maintenance.ts'
import { structuralSnapshot } from './reviewDelta.ts'
import { factsOf } from './systemMap.ts'

const now = Date.parse('2026-12-24T10:00:00Z')
const day = 86400000
const stamp = (offset: number) => new Date(now + offset).toISOString()
const packs = () => [core]
const noLinks = () => null
const service = node('api', 'service')
const owned = { ...model([service]), about: { owner: 'Platform' } }
const reviewed = (at = stamp(-day)): Model => ({
  ...owned, checked: { by: 'Asha', at }, reviewBaseline: { at, by: 'Asha', snapshot: structuralSnapshot(owned) },
})
const diagram = (id: string, drawing: Model) => stored(id, id, [], { model: drawing, savedAt: now })
const link = (offset: number) => ({ id: 'abcdefghijklmnop', expiresAt: stamp(offset), key: 'private-key', word: 'private-word', of: 'publish' })

describe('attention in this browser', () => {
  it('orders systems by the most pressing reason and leaves out a current unchanged system', () => {
    const bad = diagram('bad', { ...reviewed(), reviewBaseline: { ...reviewed().reviewBaseline!, snapshot: 'not a snapshot' } })
    const changed = diagram('changed', { ...reviewed(), nodes: [{ ...service, name: 'New API' }] })
    const legacy = diagram('legacy', { ...reviewed(), reviewBaseline: undefined })
    const deploy = (unresolved: number) => ({ scope: 'compose:prod', mappings: {}, ignored: [], last: { at: stamp(0), unresolved, partial: true } })
    const first = diagram('first', { ...model(), deployed: deploy(2) })
    const linked = diagram('linked', reviewed())
    const quiet = diagram('quiet', { ...reviewed(), deployed: deploy(0) })
    const systems = attentionOf([first, bad, changed, legacy, quiet, linked], packs, (id) => id === 'linked' ? link(14 * day) : null, now)

    expect(systems.map(({ id, reasons }) => [id, reasons.map(({ kind }) => kind)])).toEqual([
      ['linked', ['expiring-link']],
      ['changed', ['changed-review']],
      ['first', ['missing-owner', 'never-reviewed', 'deployment']],
      ['bad', ['unreadable-review']],
      ['legacy', ['unavailable-review']],
    ])
    expect(JSON.stringify(systems)).not.toMatch(/private-key|private-word/)
    expect(reasonWords(systems[0]!.reasons[0]!, new Date(now))).toBe('A link made in this browser ends on 7 Jan 2027.')
    expect(reasonWords(systems[2]!.reasons[2]!)).toContain('2 unresolved')
    expect(reasonWords(systems[3]!.reasons[0]!)).toContain('saved review could not be read')
  })

  it('retains overdue children and agrees with the dossier about edits and review age', () => {
    const at = stamp(-STALE_AFTER_MS)
    const top = diagram('system', reviewed())
    const first = diagram('moved', { ...reviewed(at), layout: { api: { x: 800, y: 400, w: 900, h: 200 } } })
    const second = diagram('renamed', { ...reviewed(at), nodes: [{ ...service, name: 'New API' }] })
    const diagrams = [top, ...[first, second].map((child) => ({ ...child, parent: { diagramId: top.id, blockId: service.id } }))]

    const dossier = dossierOf(diagrams, top.id, packs)
    const list = attentionOf(diagrams, packs, noLinks, now)
    expect(list.map(({ id, owner }) => [id, owner])).toEqual([[top.id, 'Platform']])
    expect(list[0]!.reasons.map(({ kind, diagramId }) => [kind, diagramId])).toEqual([
      ['overdue-review', first.id], ['overdue-review', second.id], ['changed-review', second.id],
    ])
    expect(reasonWords(list[0]!.reasons[0]!, new Date(now))).toBe('Review is overdue. The last was by Asha on 25 Sep.')
    expect(dossier.diagrams[1]?.freshness).toContain('no changes since review')
    expect(dossier.diagrams[2]?.freshness).toContain(reasonWords(list[0]!.reasons[2]!))
    expect(dossier.diagrams[0]?.blocks[0]?.owner).toBe(list[0]?.owner)
  })

  it('takes the age of a saved review that has no checked date from the review itself', () => {
    const baselineOnly = (at: string) => diagram('system', { ...reviewed(at), checked: undefined })
    expect(attentionOf([baselineOnly(stamp(-day))], packs, noLinks, now)).toEqual([])
    const [system] = attentionOf([baselineOnly(stamp(-100 * day))], packs, noLinks, now)
    expect(system?.reasons).toEqual([{ diagramId: 'system', diagramName: 'system', kind: 'overdue-review', by: 'Asha', at: stamp(-100 * day) }])

    // The dossier and the map say the same of it.
    const old = baselineOnly(stamp(-100 * day))
    const said = { checked: { by: 'Asha', at: stamp(-100 * day) }, stale: true }
    expect(dossierOf([old], old.id, packs).diagrams[0]).toMatchObject(said)
    expect(factsOf(old, packs)).toMatchObject(said)
  })

  it('counts only links that still work and end within the next fourteen days', () => {
    const kept = [diagram('system', reviewed())]
    for (const offset of [-1, 0, 14 * day + 1, NaN]) {
      const record = Number.isNaN(offset) ? { ...link(day), expiresAt: 'unknown' } : link(offset)
      expect(attentionOf(kept, packs, () => record, now)).toEqual([])
    }
    expect(attentionOf(kept, packs, () => link(1), now)[0]?.reasons[0]?.kind).toBe('expiring-link')
  })
})
