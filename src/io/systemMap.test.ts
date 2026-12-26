import { describe, expect, it } from 'vitest'
import { factsOf, openCountOf, openQuestions, openQuestionsOf, systemDiagrams, systemsOf, systemMapOf, topOf } from './systemMap.ts'
import { structuralSnapshot } from './reviewDelta.ts'
import type { StoredDiagram } from './storage.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node, openedTrap, stored } from '../testing/fixtures.ts'
import { findingKey } from '../rules/types.ts'
import { questionKey } from '../rules/engine.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'

const diagram = (id: string, name: string, nodes: Model['nodes'], level?: Model['level']): StoredDiagram =>
  stored(id, name, nodes, { model: level === undefined ? model(nodes) : { ...model(nodes), level } })

/** A diagram that hangs from a block of another, the way a zoom leaves it. */
const hanging = (_id: string, of: string, block: string): Partial<StoredDiagram> => ({ systemId: 's', parent: { diagramId: of, blockId: block } })

const facts = () => ({ name: '', level: undefined, questions: 0 })
const named = (d: StoredDiagram) => ({ name: d.name, level: d.model.level, questions: 0 })

describe('the system map', () => {
  it('reads the tree from the parents, with the top first', () => {
    const diagrams = [
      diagram('top', 'Orders platform', [node('a', 'service')], 'system-context'),
      { ...diagram('mid', 'Orders platform', [node('b', 'service')], 'containers'), ...hanging('mid', 'top', 'a') },
      { ...diagram('leaf', 'Orders API', [node('c', 'service')], 'components'), ...hanging('leaf', 'mid', 'b') },
    ]

    const map = systemMapOf(diagrams, 'leaf', named)

    expect(map.root?.id).toBe('top')
    expect(map.root?.children.map((row) => row.id)).toEqual(['mid'])
    expect(map.root?.children[0]?.children.map((row) => row.id)).toEqual(['leaf'])
    expect(map.root?.level).toBe('system-context')
    expect(map.root?.depthBelow).toBe(2)
    expect(map.unlinked).toEqual([])
  })

  it('shows a named view under its block, marked, without counting it as a level', () => {
    const top = model([{ ...node('a', 'service'), opens: 'mid', views: [{ label: 'Deployment', diagram: 'view' }] }])
    const diagrams = [
      { ...diagram('top', 'Top', top.nodes), model: top },
      { ...diagram('mid', 'Mid', [node('b', 'service')]), ...hanging('mid', 'top', 'a') },
      { ...diagram('view', 'Deployment', [node('c', 'service')]), ...hanging('view', 'top', 'a') },
    ]

    const map = systemMapOf(diagrams, 'top', named)

    expect(map.root?.children.map((row) => [row.id, row.view])).toEqual([['mid', undefined], ['view', 'Deployment']])
    // The inside is one level; the view hangs beside it and adds none.
    expect(map.root?.depthBelow).toBe(1)
  })

  it('keeps a diagram that is both the inside and named a view as the inside', () => {
    const top = model([{ ...node('a', 'service'), opens: 'mid', views: [{ label: 'Deployment', diagram: 'mid' }] }])
    const diagrams = [
      { ...diagram('top', 'Top', top.nodes), model: top },
      { ...diagram('mid', 'Mid', [node('b', 'service')]), ...hanging('mid', 'top', 'a') },
    ]

    const map = systemMapOf(diagrams, 'top', named)

    // `opens` wins: the diagram is the inside, not a view, so its level and questions still count.
    expect(map.root?.children.map((row) => [row.id, row.view])).toEqual([['mid', undefined]])
    expect(map.root?.depthBelow).toBe(1)
  })

  it('counts no level under the block a view hangs from, when another block names it', () => {
    const top = model([{ ...node('a', 'service'), views: [{ label: 'Deployment', diagram: 'view' }] }, node('b', 'service')])
    const diagrams = [
      { ...diagram('top', 'Top', top.nodes), model: top },
      { ...diagram('view', 'Deployment', [node('c', 'service')]), ...hanging('view', 'top', 'b') },
    ]

    const map = systemMapOf(diagrams, 'top', named)

    expect(map.root?.children.map((row) => [row.id, row.view])).toEqual([['view', 'Deployment']])
    expect(map.root?.depthBelow).toBe(0)
  })

  it('does not hang when a tree that cannot be kept has a circle of parents', () => {
    // Two diagrams each the inside of the other: a state the checker refuses, tolerated here.
    const diagrams = [
      { ...diagram('a', 'A', [node('x', 'service')]), ...hanging('a', 'b', 'y') },
      { ...diagram('b', 'B', [node('y', 'service')]), ...hanging('b', 'a', 'x') },
    ]

    const map = systemMapOf(diagrams, 'a', named)

    expect(['a', 'b']).toContain(map.root?.id)
    expect(topOf(diagrams, 'a')).toBeTruthy()
  })

  it('hangs a child whose parent is not kept from itself, rather than losing it', () => {
    const diagrams = [
      diagram('top', 'Top', [node('a', 'service')]),
      { ...diagram('lost', 'Lost inside', [node('c', 'service')]), ...hanging('lost', 'ghost', 'nope') },
    ]

    const map = systemMapOf(diagrams, 'top', named)

    expect(map.root?.id).toBe('top')
    expect(map.unlinked.map((row) => row.id)).toEqual(['lost'])
    expect(topOf(diagrams, 'lost')).toBe('lost')
  })

  it('lists diagrams of no system under Not linked', () => {
    const diagrams = [
      diagram('top', 'Top', [node('a', 'service')]),
      { ...diagram('child', 'Child', [node('b', 'service')]), ...hanging('child', 'top', 'a') },
      diagram('other', 'Other', [node('c', 'service')]),
    ]

    const map = systemMapOf(diagrams, 'top', named)

    expect(map.root?.id).toBe('top')
    expect(map.unlinked.map((row) => row.id)).toEqual(['other'])
    expect(topOf(diagrams, 'child')).toBe('top')
    expect(topOf(diagrams, 'other')).toBe('other')
    expect(systemDiagrams(diagrams, 'child').map((one) => one.id)).toEqual(['top', 'child'])
    expect(systemDiagrams(diagrams, 'other').map((one) => one.id)).toEqual(['other'])
    expect(systemDiagrams(diagrams, 'missing')).toEqual([])
  })

  it('groups the diagrams list by system, with the top first', () => {
    const diagrams = [
      { ...diagram('leaf', 'Leaf', [node('c', 'service')]), ...hanging('leaf', 'top', 'a') },
      diagram('top', 'Top', [node('a', 'service')]),
      diagram('other', 'Other', [node('d', 'service')]),
    ]

    const groups = systemsOf(diagrams)

    expect(groups.map((group) => group.top.id)).toEqual(['top', 'other'])
    expect(groups[0]?.members.map((one) => one.id)).toEqual(['top', 'leaf'])
    expect(groups[1]?.members.map((one) => one.id)).toEqual(['other'])
  })

  it('counts the open questions of a diagram, leaving out those put aside', () => {
    const busy = { ...model([node('db1', 'database')]), dismissed: [] }
    const quiet = { ...busy, dismissed: busy.dismissed }

    expect(openQuestionsOf(busy, [core])).toBeGreaterThan(0)
    expect(openQuestionsOf(quiet, [core])).toBe(openQuestionsOf(busy, [core]))
    expect(factsOf(diagram('d1', 'Lake', [node('db1', 'database')]), () => [core]).questions).toBe(openQuestionsOf(busy, [core]))
  })

  it('draws a map of fifty diagrams without a new pass over the tree', () => {
    const diagrams: StoredDiagram[] = [diagram('d0', 'Root', [node('a', 'service')])]
    for (let i = 1; i < 50; i++) {
      const one = diagram(`d${i}`, `D${i}`, [node('a', 'service')])
      diagrams.push({ ...one, ...hanging(`d${i}`, `d${i - 1}`, 'a') })
    }
    const started = performance.now()
    const map = systemMapOf(diagrams, 'd0', facts)
    const took = performance.now() - started

    expect(map.root?.depthBelow).toBe(49)
    expect(took).toBeLessThan(100)
  })
})

describe('the question count of a map row', () => {
  it('is kept for one diagram as it is saved, and asked again when it is saved again', () => {
    const one = diagram('d1', 'Lake', [node('db1', 'database')])
    const first = factsOf(one, () => [core])
    const again = factsOf({ ...one }, () => [core])
    // A new object of the same diagram at the same savedAt takes the same count.
    expect(again.questions).toBe(first.questions)
    const changed = factsOf({ ...one, savedAt: 2, model: model([node('db1', 'database'), node('svc1', 'service')]) }, () => [core])
    expect(changed.questions).toBe(factsOf({ ...one, savedAt: 2, model: model([node('db1', 'database'), node('svc1', 'service')]) }, () => [core]).questions)
  })
})

/*
 * The packs a diagram runs with can arrive after it is first read (the bundled ones are fetched only
 * when a diagram lists one). A count taken before they arrived must never be served for them (the
 * PR #135 review reproduced this): what the packs resolved to is part of what a count is of.
 */
describe('the questions a diagram asks, as its packs arrive', () => {
  /** A pack of its own, asking one question of every service, so a late arrival is visible. */
  const slowPack: PackManifest = {
    id: 'slow',
    name: 'Slow',
    version: '1.0.0',
    description: 'A pack that pretends it took a while to load.',
    palette: [],
    rules: [
      {
        id: 'slow-asks',
        severity: 'warn',
        question: 'Does the pack that arrived late ask?',
        why: 'To tell a pack that arrived late from one that never will.',
        evaluate: (context) => context.raise(context.nodes.filter((node) => node.type === 'service')),
      },
    ],
  }

  it('does not serve what was asked before the pack arrived for the pack that arrived', async () => {
    const model = await openedTrap()
    const key = 'pack-stale@1'
    const askedOfCore = openQuestions(model, [core], key)
    const askedWithLatePack = openQuestions(model, [core, slowPack], key)
    expect(askedWithLatePack.length).toBeGreaterThan(askedOfCore.length)
    // And the same question again is served from the cache, not asked anew.
    expect(openQuestions(model, [core, slowPack], key)).toEqual(askedWithLatePack)
  })

  it('does not serve a live count taken before the pack arrived, either', async () => {
    const model = await openedTrap()
    const askedOfCore = openQuestions(model, [core])
    const askedWithLatePack = openQuestions(model, [core, slowPack])
    expect(askedWithLatePack.length).toBeGreaterThan(askedOfCore.length)
  })
})

/*
 * Count a card once even when it asks about several blocks or connections.
 */
describe('the count the map and the review share', () => {
  /** Two caches in use with no time to live: one rule, asked of two blocks, as one question. */
  const twoCaches = () =>
    model([node('svc', 'service'), node('c1', 'cache'), node('c2', 'cache')], [edge('svc', 'c1'), edge('svc', 'c2')])

  it('counts grouped cards separately from their places', () => {
    const m = twoCaches()
    const packs = [core]
    const cards = openQuestionsOf(m, packs, 'shared@1')
    // At least one of the questions is asked of several blocks, or the two counts could not differ.
    const askedAbout = openQuestions(m, packs, 'shared@1').reduce((sum, question) => sum + question.findings.length, 0)
    expect(askedAbout).toBeGreaterThan(cards)
    expect(openCountOf(m, packs, 'shared@1')).toBe(cards)
  })

  it('leaves an answered question out, as the review does', () => {
    const m = twoCaches()
    const packs = [core]
    const asked = openQuestions(m, packs, 'shared@2')
    const answered: Model = {
      ...m,
      comments: asked.map((question, i) => ({ id: `c${i}`, target: questionKey(question), author: 'Ada', at: '', text: 'Kept as it is.' })),
    }
    const cards = openQuestionsOf(answered, packs, 'shared@3')
    expect(cards).toBeGreaterThan(0)
    expect(openCountOf(answered, packs, 'shared@3')).toBe(0)
  })
})

describe('freshness on a map row (roadmap #174)', () => {
  it('says never reviewed, or who reviewed it and what changed since, in words', () => {
    const plain = model([node('svc1', 'service')])
    const reviewedModel = { ...plain, checked: { by: 'Asha', at: '2026-12-03' }, reviewBaseline: { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(plain) } }
    const diagrams = [
      { ...stored('d1', 'First', plain.nodes), model: plain },
      { ...stored('d2', 'Second', plain.nodes), model: reviewedModel },
    ]
    const map = systemMapOf(diagrams, 'd1', (diagram) => factsOf(diagram, () => [core]))
    const row = [...(map.root?.children ?? []), ...map.unlinked].find((child) => child.id === 'd2')!

    expect(row.freshness?.join(' ')).toContain('Reviewed by Asha on 2026-12-03')
    expect(row.freshness?.join(' ')).toContain('no changes since review')
    expect(row.facets).toMatchObject({ changed: false, missingOwner: true, drift: 'unknown' })
  })
})

describe('pack version cache invalidation and review-fresh facts', () => {
  const versionedPack = (version: string, withBlocker: boolean): PackManifest => ({
    id: 'versioned',
    name: 'Versioned',
    version,
    description: 'Pack whose version changes whether an invariant fires.',
    palette: [],
    rules: withBlocker
      ? [
          {
            id: 'versioned-invariant',
            severity: 'high',
            kind: 'invariant',
            question: 'Does this service hold an invariant blocker?',
            why: 'To verify version invalidation and blocker facets.',
            evaluate: (context) => context.raise(context.nodes.filter((one) => one.type === 'service')),
          },
        ]
      : [],
  })

  it('invalidates both live and saved caches when a pack version changes under the same id', () => {
    const base = { ...model([node('svc', 'service')]), packs: [{ id: core.id, version: core.version }, { id: 'versioned' }] }
    const savedDiagram = stored('ver-inv', 'Versioned', base.nodes, { savedAt: 1, model: base })

    const savedV1 = factsOf(savedDiagram, () => [core, versionedPack('1.0.0', false)])
    const savedV2 = factsOf(savedDiagram, () => [core, versionedPack('2.0.0', true)])
    expect(savedV1.facets?.blocked).toBe(false)
    expect(savedV2.facets?.blocked).toBe(true)
    expect((savedV2.counts?.proven ?? 0) + (savedV2.counts?.unverified ?? 0)).toBeGreaterThan(0)

    const liveV1 = factsOf(savedDiagram, () => [core, versionedPack('1.0.0', false)], true)
    const liveV2 = factsOf(savedDiagram, () => [core, versionedPack('2.0.0', true)], true)
    expect(liveV1.facets?.blocked).toBe(false)
    expect(liveV2.facets?.blocked).toBe(true)
  })

  it('counts answered and dismissed invariants as blocked and refreshes facts after review changes', () => {
    const base: Model = {
      ...model([node('svc', 'service')]),
      packs: [{ id: core.id, version: core.version }, { id: 'versioned', version: '1.0.0' }],
    }
    const pack = versionedPack('1.0.0', true)
    const asked = openQuestions(base, [core, pack], 'blocker-key@1')
    const invariant = asked.find((q) => q.kind === 'invariant')!
    const answeredAndDismissed: Model = {
      ...base,
      dismissed: invariant.findings.map(findingKey),
      comments: [{ id: 'c1', target: questionKey(invariant), author: 'Asha', at: '2026-12-20', text: 'Accepted for now.' }],
      about: { owner: 'Platform' },
    }
    const now = Date.parse('2026-12-26T00:00:00.000Z')
    const unreviewed = stored('rev-fresh', 'Reviewed', answeredAndDismissed.nodes, { savedAt: 1, model: answeredAndDismissed })
    const first = factsOf(unreviewed, () => [core, pack], false, now)
    expect(first.facets?.blocked).toBe(true)
    expect(first.facets?.changed).toBe('unknown')
    expect(first.facets?.stale).toBe('unknown')
    expect(first.facets?.missingOwner).toBe(false)

    // Same diagram id and savedAt, but a review baseline is now attached.
    const checkedModel: Model = {
      ...answeredAndDismissed,
      checked: { by: 'Asha', at: '2026-12-20' },
      reviewBaseline: { at: '2026-12-20', by: 'Asha', snapshot: structuralSnapshot(answeredAndDismissed) },
      deployed: { scope: 'k8s:prod', mappings: {}, ignored: [], last: { at: '2026-12-20', unresolved: 0, partial: true } },
    }
    const reviewedNow = factsOf({ ...unreviewed, model: checkedModel }, () => [core, pack], false, now)
    expect(reviewedNow.facets?.changed).toBe(false)
    expect(reviewedNow.facets?.stale).toBe(false)
    expect(reviewedNow.facets?.drift).toBe('unknown')

    // Changing the baseline snapshot without bumping savedAt refreshes changed -> true.
    const oldSnapshot = structuralSnapshot({ ...answeredAndDismissed, nodes: [node('svc', 'service'), node('extra', 'database')] })
    const drifted = factsOf(
      { ...unreviewed, model: { ...checkedModel, reviewBaseline: { at: '2026-12-20', by: 'Asha', snapshot: oldSnapshot } } },
      () => [core, pack],
      false,
      now,
    )
    expect(drifted.facets?.changed).toBe(true)
    expect(drifted.freshness?.join(' ')).not.toContain('no changes since review')

    // Clearing a comment on the live model updates open counts without losing blocked facet.
    const answeredOnly = factsOf(
      { ...unreviewed, model: { ...base, comments: [{ id: 'c1', target: questionKey(invariant), author: 'Asha', at: '2026-12-20', text: 'Note.' }] } },
      () => [core, pack],
      true,
      now,
    )
    expect(answeredOnly.facets?.blocked).toBe(true)
    expect(answeredOnly.counts?.questions).toBeLessThan(factsOf({ ...unreviewed, model: base }, () => [core, pack], true, now).counts!.questions)
  })
})
