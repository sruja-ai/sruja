import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { STALE_AFTER_MS } from '../model/checked.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node, stored } from '../testing/fixtures.ts'
import { dossierOf } from './dossier.ts'
import { attentionOf, linkCopiesOf, reasonWords } from './maintenance.ts'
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
    const first = diagram('first', { ...model([service]), deployed: deploy(2) })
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

  it('leaves out a system whose diagrams hold nothing until it gets its first block', () => {
    const blank = diagram('blank', model())
    const blankChild = { ...diagram('blank-child', model()), parent: { diagramId: blank.id, blockId: 'placeholder' } }
    expect(attentionOf([blank], packs, noLinks, now)).toEqual([])
    expect(attentionOf([blank, blankChild], packs, noLinks, now)).toEqual([])

    const started = diagram('blank', model([service]))
    const systems = attentionOf([started], packs, noLinks, now)
    expect(systems.map(({ id, reasons }) => [id, reasons.map(({ kind }) => kind)])).toEqual([
      ['blank', ['missing-owner', 'never-reviewed']],
    ])
  })

  it('still lists a system with an empty diagram beside a drawn one, for the drawn one only', () => {
    const drawnTop = diagram('system', model([service]))
    const emptyChild = { ...diagram('empty-child', model()), parent: { diagramId: drawnTop.id, blockId: service.id } }
    const listed = attentionOf([drawnTop, emptyChild], packs, noLinks, now)
    expect(listed.map(({ id, reasons }) => [id, reasons.map(({ kind, diagramId }) => [kind, diagramId])])).toEqual([
      ['system', [['missing-owner', 'system'], ['never-reviewed', 'system']]],
    ])

    const quietTop = diagram('quiet', reviewed())
    const quietEmptyChild = { ...diagram('quiet-child', model()), parent: { diagramId: quietTop.id, blockId: service.id } }
    expect(attentionOf([quietTop, quietEmptyChild], packs, noLinks, now)).toEqual([])

    const emptyTop = diagram('empty-top', model())
    const drawnChild = { ...diagram('drawn-child', model([service])), parent: { diagramId: emptyTop.id, blockId: 'placeholder' } }
    const fromChild = attentionOf([emptyTop, drawnChild], packs, noLinks, now)
    expect(fromChild.map(({ id, reasons }) => [id, reasons.map(({ kind, diagramId }) => [kind, diagramId])])).toEqual([
      ['empty-top', [['missing-owner', 'empty-top'], ['never-reviewed', 'drawn-child']]],
    ])
  })

  it('still lists an empty diagram whose share link is about to end', () => {
    const blank = diagram('blank', model())
    const systems = attentionOf([blank], packs, () => link(day), now)
    expect(systems.map(({ id, reasons }) => [id, reasons.map(({ kind }) => kind)])).toEqual([
      ['blank', ['expiring-link']],
    ])
    expect(attentionOf([blank], packs, () => link(14 * day + 1), now)).toEqual([])
  })

  it('says that a review date is not known when it cannot be read, instead of taking the review as current', () => {
    const [system] = attentionOf([diagram('system', reviewed('last spring'))], packs, noLinks, now)
    expect(system?.reasons.map(({ kind }) => kind)).toEqual(['unknown-review-date'])
    expect(reasonWords(system!.reasons[0]!)).toBe('The date of the last review, by Asha, is not known.')
  })

  it('lists a team link that ends within fourteen days beside a link made in this browser', () => {
    const kept = [diagram('system', reviewed())]
    const team = (offset: number) => attentionOf(kept, packs, noLinks, now, () => stamp(offset))
    expect(reasonWords(team(3 * day)[0]!.reasons[0]!, new Date(now))).toBe('The team link ends on 27 Dec. Publish again to keep it open.')
    for (const offset of [0, 14 * day + 1]) expect(team(offset)).toEqual([])
    expect(attentionOf(kept, packs, () => link(day), now, () => stamp(day))[0]?.reasons).toHaveLength(2)
  })
})

describe('the copies of team links on this device', () => {
  const versions: Record<string, number> = { old: 1, inside: 3, quiet: 2 }
  const originOfDiagram = (id: string) => id in versions ? { share: id === 'quiet' ? 'link-b' : 'link-a', version: versions[id]! } : null

  it('takes the newest copy, found by any of its diagrams, and names each reason once for the whole system', () => {
    const old = diagram('old', reviewed(stamp(-STALE_AFTER_MS)))
    const top = diagram('top', model([service]))
    const inside = { ...diagram('inside', model([service])), parent: { diagramId: 'top', blockId: 'api' } }
    const diagrams = [old, top, inside, diagram('quiet', reviewed()), diagram('own', model([service]))]
    const copies = linkCopiesOf(diagrams, attentionOf(diagrams, packs, noLinks, now), originOfDiagram)
    expect([...copies]).toEqual([
      ['link-a', { systemId: 'top', version: 3, reasons: ['No system owner', 'Never reviewed'] }],
      ['link-b', { systemId: 'quiet', version: 2, reasons: [] }],
    ])
  })

  it('does not take a publish as a review', () => {
    const drawn = diagram('old', reviewed(stamp(-STALE_AFTER_MS)))
    const copies = (version: number) => linkCopiesOf([drawn], attentionOf([drawn], packs, noLinks, now), () => ({ share: 'link-a', version }))
    expect(copies(9).get('link-a')?.reasons).toEqual(['Overdue review'])
    expect(copies(9).get('link-a')?.reasons).toEqual(copies(1).get('link-a')?.reasons)
  })
})

it('identifies the deployment snapshot and keeps a partial comparison distinct from a review', () => {
  const deployed = { scope: 'compose:prod', mappings: {}, ignored: [], last: { at: stamp(-day), unresolved: 2, partial: true } }
  const [system] = attentionOf([diagram('store', { ...reviewed(stamp(-7 * day)), deployed })], packs, noLinks, now)
  const reason = system!.reasons.find(item => item.kind === 'deployment')!
  expect(reasonWords(reason, new Date(now))).toBe('2 unresolved deployment differences in compose:prod. Partial snapshot from 23 Dec. Compare a complete snapshot before removing anything.')
})

it('keeps unresolved additions visible before any blocks are drawn, even without a readable snapshot date', () => {
  const deployed = { scope: 'kubernetes:test', mappings: {}, ignored: [], last: { at: 'unknown', unresolved: 1, partial: false } }
  const [system] = attentionOf([diagram('blank', { ...model([]), deployed })], packs, noLinks, now)
  expect(system?.reasons.map(reason => reasonWords(reason))).toEqual(['1 unresolved deployment difference in kubernetes:test. Snapshot date unknown.'])
})
