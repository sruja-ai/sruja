import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as componentDesign } from '../packs/componentDesign/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { supersedeDecision } from '../model/decisions.ts'
import { access, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { addConnection, updateBlock, updateConnections } from '../model/ops.ts'
import { parseModel } from '../model/validate.ts'
import type { Model } from '../model/types.ts'
import { runRules } from '../rules/engine.ts'
import { comparisonUnavailableOf, deltaBetween, deltaCountOf, deltaSince, readSnapshot, structuralSnapshot } from './reviewDelta.ts'

const base = (): Model =>
  model(
    [
      { ...node('client', 'client'), name: 'Storefront' },
      { ...node('svc1', 'service'), name: 'Orders API' },
      { ...node('db1', 'database'), name: 'Orders DB' },
    ],
    [edge('client', 'svc1', { interaction: 'call', call: 'sync' }), edge('svc1', 'db1', { interaction: 'read-write' })],
  )

/** The drawing as a review left it: checked, with the baseline of what it meant then. */
const reviewed = (): Model => {
  const m = base()
  return { ...m, checked: { by: 'Asha', at: '2026-12-03' }, reviewBaseline: { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(m) } }
}

describe('structuralSnapshot (roadmap #173)', () => {
  it('is unmoved by dragging, and moved by what a block means', () => {
    const m = base()
    const dragged: Model = { ...m, layout: { ...m.layout, svc1: { ...m.layout.svc1!, x: m.layout.svc1!.x + 200 } } }
    expect(structuralSnapshot(dragged)).toBe(structuralSnapshot(m))

    const retyped = updateBlock(m, 'svc1', { props: { instances: 3 } })
    expect(structuralSnapshot(retyped)).not.toBe(structuralSnapshot(m))
  })

  it('reads the same whichever order the blocks were written in', () => {
    const a = model([node('a', 'service'), node('b', 'service')])
    const b = model([node('b', 'service'), node('a', 'service')])
    expect(structuralSnapshot(a)).toBe(structuralSnapshot(b))
  })

  // What the review reads of evidence is kept, so a question about a guess is not new after every
  // review; who made it, when and how sure is not, since a baseline travels with the file.
  it('keeps the evidence the review reads, and nothing of who, when or how sure', () => {
    const m = model([
      { ...node('svc1', 'service'), evidence: { instances: { origin: 'inferred', actor: 'Ada', tool: 'outline import', at: '2026-12-18T00:00:00Z', confidence: 0.6 } } },
      { ...node('db1', 'database'), evidence: { replicas: { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } } },
    ])
    const snapshot = structuralSnapshot(m)

    expect(snapshot).not.toContain('Ada')
    expect(snapshot).not.toContain('outline import')
    expect(snapshot).not.toContain('0.6')
    const back = readSnapshot(snapshot)
    expect(back?.nodes.find((one) => one.id === 'svc1')?.evidence).toEqual({ instances: { origin: 'inferred' } })
    expect(back?.nodes.find((one) => one.id === 'db1')?.evidence).toEqual({ replicas: { origin: 'generated', confirmed: true } })
    expect(deltaBetween(back!, m, [core]).questions).toEqual({ new: [], resolved: [], unverified: [] })
  })

  // A snapshot sorts its blocks, so a rule that names them as it walked may word a question in
  // another order. The first review of #214 caught this on both examples: each was said to have
  // one question resolved and one new, with the same words on each side.
  it('finds nothing changed between every single-diagram example and a snapshot of itself', async () => {
    // One example is a save of four diagrams, which the comparison refuses; the other 20 are read.
    const texts = import.meta.glob<string>('../../examples/*.json', { eager: true, query: '?raw', import: 'default' })
    const packsById = new Map([core, healthcare, componentDesign].map((pack) => [pack.id, pack]))
    let read = 0
    for (const [path, text] of Object.entries(texts)) {
      const raw = JSON.parse(text) as { diagrams?: { model: Record<string, unknown> }[] } & Record<string, unknown>
      if (raw.diagrams !== undefined && raw.diagrams.length !== 1) continue
      const diagram = raw.diagrams?.[0]?.model ?? raw
      const listed = (diagram as { packs?: { id: string }[] }).packs ?? []
      const packs = listed.flatMap((ref) => packsById.get(ref.id) ?? [])
      const active = packs.length > 0 ? packs : [core]
      const opened = await parseModel(diagram, active)
      if (!opened.ok) throw new Error(`${path} does not open: ${opened.errors.join('; ')}`)
      const back = readSnapshot(structuralSnapshot(opened.model))
      if (back === undefined) throw new Error(`${path}'s snapshot does not read back`)

      const delta = deltaBetween(back, opened.model, active)
      expect(delta.questions, path).toEqual({ new: [], resolved: [], unverified: [] })
      // Not only the questions: an equal array must not read as a changed property either.
      expect(deltaCountOf(delta), path).toBe(0)
      read++
    }
    expect(read).toBe(20)
  })
})

describe('deltaBetween (roadmap #173)', () => {
  it('names an added dependency by both of its ends, and a new question beside it', () => {
    const before = base()
    // The connection needs its block first: one new service that writes the store.
    const grown: Model = { ...before, nodes: [...before.nodes, { ...node('audit', 'service'), name: 'Audit log' }] }
    const connected = addConnection(grown, 'audit', 'db1', [core])

    const delta = deltaBetween(before, connected, [core])

    expect(delta.additions).toEqual(['Audit log'])
    expect(delta.connections.some((line) => line.includes('Audit log') && line.includes('Orders DB'))).toBe(true)
    // A store written by another service is asked about: the new question is named.
    expect(delta.questions.new.length).toBeGreaterThan(0)
  })

  // A finding is known by what it is, not by how it came out: confirming a guess proves the overrun
  // the rule already asked about, and answers the evidence question alone. The question that only
  // changed its outcome is neither new nor no longer asked — otherwise a confirmation, the very
  // thing this change asks people to do, would read as one question come and another gone.
  it('says nothing new or gone about a question a confirmation only proved', () => {
    const pair = (confirmed: boolean) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c1', 'service'), node('c2', 'service')],
        [
          edge('a', 'b', { timeoutMs: 100 }),
          edge('b', 'c1', { timeoutMs: 60000, retries: 3 }),
          {
            ...edge('b', 'c2', { timeoutMs: 60000, retries: 3 }),
            evidence: confirmed ? { retries: { origin: 'inferred', confirmedBy: 'Asha', confirmedAt: '2026-12-21T00:00:00Z' } } : { retries: { origin: 'inferred' } },
          },
        ],
      )
    const unconfirmed = pair(false)
    const evidenceAsked = runRules(unconfirmed, [core]).find((finding) => finding.ruleId === 'core-unconfirmed-evidence')!.question

    const delta = deltaBetween(unconfirmed, pair(true), [core])

    expect(delta.questions.new).toEqual([])
    expect(delta.questions.resolved).toEqual([evidenceAsked])
  })

  it('names a rename as one change, not a removal and an addition', () => {
    const before = base()
    const after = updateBlock(before, 'svc1', { name: 'Checkout API' })

    const delta = deltaBetween(before, after, [core])

    expect(delta.renames).toEqual([{ from: 'Orders API', to: 'Checkout API' }])
    expect(delta.additions).toEqual([])
    expect(delta.removals).toEqual([])
  })

  it('names a new type, a moved connection and a setting changed along with the name', () => {
    const before = model(
      [{ ...node('a', 'service'), name: 'API' }, { ...node('b', 'database'), name: 'Orders' }, { ...node('c', 'database'), name: 'Ledger' }],
      [edge('a', 'b', {}, 'e1')],
    )
    const after = {
      ...before,
      nodes: [{ ...before.nodes[0]!, name: 'Gateway', props: { instances: 3 } }, { ...before.nodes[1]!, type: 'cache', about: { owner: 'Data team' } }, before.nodes[2]!],
      edges: [edge('a', 'c', {}, 'e1')],
    }

    const delta = deltaBetween(before, after, [core])

    expect(delta.renames).toEqual([{ from: 'API', to: 'Gateway' }])
    expect(delta.connections).toEqual(['Gateway → Ledger changed, it was API → Orders'])
    expect(delta.propertyEdits).toEqual(['Gateway: instances changed', 'Orders: type (Database → Cache) changed'])
    expect(delta.ownership).toHaveLength(1)
  })

  it('summarizes an inherited owner change once, not once per block', () => {
    const inherited: Model = {
      ...model([
        { ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' } },
        { ...node('a', 'service'), name: 'A', parent: 'zone1' },
        { ...node('b', 'service'), name: 'B', parent: 'zone1' },
        { ...node('c', 'service'), name: 'C' },
      ]),
    }
    const reowned: Model = { ...inherited, about: { owner: 'Data team' } }

    const delta = deltaBetween(inherited, reowned, [core])

    expect(delta.ownership).toEqual(['the diagram\u2019s default owner changed to "Data team". 3 blocks changed owner'])
  })

  it('keeps a rule change apart from a structural one', () => {
    const before = base()
    const after: Model = { ...before, enabledRules: ['core-no-owner'] }

    const delta = deltaBetween(before, after, [core])

    expect(delta.ruleChanges.length).toBe(1)
    expect(delta.ruleChanges[0]).toContain('core-no-owner')
    expect(delta.additions).toEqual([])
    expect(delta.removals).toEqual([])
  })

  it('says what a property edit moved, and what a connection changed', () => {
    const before = base()
    const sized = updateBlock(before, 'svc1', { props: { instances: 4 } })
    const slowed = updateConnections(sized, ['svc1->db1'], { timeoutMs: 0 })

    const delta = deltaBetween(before, slowed, [core])

    expect(delta.propertyEdits.some((line) => line.includes('Orders API') && line.includes('instances'))).toBe(true)
    expect(delta.connections.some((line) => line.includes('Orders DB'))).toBe(true)
  })

  it('answers an unchanged pair with nothing to say', () => {
    const m = base()
    const delta = deltaBetween(m, m, [core])
    expect(delta.additions).toEqual([])
    expect(delta.removals).toEqual([])
    expect(delta.renames).toEqual([])
    expect(delta.connections).toEqual([])
    expect(delta.propertyEdits).toEqual([])
    expect(delta.ownership).toEqual([])
    expect(delta.questions.new).toEqual([])
    expect(delta.questions.resolved).toEqual([])
    expect(delta.ruleChanges).toEqual([])
  })
})

describe('the baseline and the delta since it (roadmap #173)', () => {
  it('reads the baseline back from the model, and a change since it is said, and undone it is gone', () => {
    const m = reviewed()
    const edited = updateConnections(m, ['client->svc1'], { timeoutMs: 0 })
    const delta = deltaSince(m.reviewBaseline!.snapshot, edited, [core])
    expect(delta.connections.length + delta.questions.new.length).toBeGreaterThan(0)

    const undone = deltaSince(m.reviewBaseline!.snapshot, m, [core])
    expect(undone.connections).toEqual([])
    expect(undone.questions.new).toEqual([])
  })

  it('says comparison is unavailable for an old checked date with no baseline, and keeps the date', () => {
    const old: Model = { ...model([node('svc1', 'service')]), checked: { by: 'Asha', at: '2026-01-01' } }
    expect(comparisonUnavailableOf(old)).toBe(true)
    expect(old.checked).toEqual({ by: 'Asha', at: '2026-01-01' })

    expect(comparisonUnavailableOf(reviewed())).toBe(false)
    expect(comparisonUnavailableOf(model([node('svc1', 'service')]))).toBe(false)
  })
})

describe('marking as checked records the baseline (roadmap #173)', () => {
  it('records who and when, and what the drawing meant, in one step; undo takes it back', async () => {
    const { createInitialState, useDiagram } = await import('../state/store.ts')
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(base())
    const beforeModel = useDiagram.getState().model

    useDiagram.getState().markChecked('Asha')
    const marked = useDiagram.getState().model
    expect(marked.reviewBaseline).toEqual({ at: marked.checked?.at, by: 'Asha', snapshot: structuralSnapshot(beforeModel) })
    expect(marked.checked?.by).toBe('Asha')

    useDiagram.getState().undo()
    const undone = useDiagram.getState().model
    expect(undone.reviewBaseline).toBeUndefined()
    expect(undone.checked).toBeUndefined()
  })
})

describe('about edits other than the owner (whole-branch review)', () => {
  it('a docs or dashboard link changed since the review is said, not swallowed as the owner story', () => {
    const m = reviewed()
    const relinked = updateBlock(m, 'db1', { about: { docs: 'https://docs.example.com/orders' } })

    const delta = deltaSince(m.reviewBaseline!.snapshot, relinked, [core])

    expect(delta.propertyEdits.length).toBeGreaterThan(0)
    expect(delta.propertyEdits.join(' ')).toContain('docs')
  })

  it('an owner-only change still reads as the ownership story, once', () => {
    const m = reviewed()
    const reowned = updateBlock(m, 'svc1', { about: { owner: 'Checkout team' } })

    const delta = deltaSince(m.reviewBaseline!.snapshot, reowned, [core])

    expect(delta.ownership.length).toBe(1)
    expect(delta.propertyEdits).toEqual([])
  })
})

// The whole-PR review: a diagram's own About defaults are part of what a review stands on.
describe('the diagram defaults in the baseline', () => {
  it('a review of a diagram with About defaults reports no phantom owner change', () => {
    const m: Model = { ...reviewed(), about: { owner: 'Data team' } }
    m.reviewBaseline = { at: m.reviewBaseline!.at, by: m.reviewBaseline!.by, snapshot: structuralSnapshot(m) }

    const delta = deltaSince(m.reviewBaseline.snapshot, m, [core])

    expect(delta.ownership).toEqual([])
  })

  it('a diagram default other than the owner, changed after the review, is said', () => {
    const m: Model = { ...reviewed(), about: { runbook: 'https://wiki.example.com/system' } }
    m.reviewBaseline = { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(m) }
    const changed: Model = { ...m, about: { runbook: 'https://wiki.example.com/new-place' } }

    const delta = deltaBetween(m, changed, [core])

    expect(delta.propertyEdits.join(' ')).toContain('runbook')
  })

  it('the diagram default owner changed after the review reads as the ownership story', () => {
    const m: Model = { ...reviewed() }
    m.reviewBaseline = { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(m) }
    const reowned: Model = { ...m, about: { owner: 'Data team' } }

    const delta = deltaBetween(m, reowned, [core])

    expect(delta.ownership.length).toBe(1)
    expect(delta.ownership[0]).toContain('Data team')
  })
})

describe('deltaCountOf (PR-200 review: one count, two readers)', () => {
  it('counts every group the delta carries, the rules included', () => {
    const before: Model = { ...reviewed(), enabledRules: ['core-no-owner'], about: { owner: 'Data team' } }
    before.reviewBaseline = { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(before) }
    const after: Model = { ...updateBlock(before, 'svc1', { name: 'Checkout API' }), enabledRules: [] }

    const delta = deltaBetween(before, after, [core])
    const total = deltaCountOf(delta)
    const structural = delta.additions.length + delta.removals.length + delta.renames.length + delta.connections.length + delta.propertyEdits.length + delta.ownership.length + delta.questions.new.length + delta.questions.resolved.length

    expect(delta.ruleChanges).toEqual(['core-no-owner switched off'])
    expect(total).toBe(structural + delta.ruleChanges.length)
    expect(total).toBeGreaterThan(structural)
  })

  it('answers an empty delta with zero', () => {
    const m = reviewed()
    expect(deltaCountOf(deltaBetween(m, m, [core]))).toBe(0)
  })
})

describe('the decision bindings in a snapshot (roadmap #1124)', () => {
  it('a snapshot without bindings is as it was, and one with bindings keeps them', () => {
    const drawing = paymentsDrawing()
    expect(structuralSnapshot(drawing)).not.toContain('decisionBindings')
    const bound = withBindings(drawing, [bindingFor()])
    const read = readSnapshot(structuralSnapshot(bound))
    expect(read?.decisionBindings).toEqual([bindingFor()])
  })

  it('binding a decision changes the snapshot and counts as a change since the review', () => {
    const drawing = paymentsDrawing()
    const before = readSnapshot(structuralSnapshot(drawing), drawing)!
    const bound = withBindings(drawing, [bindingFor()])
    const delta = deltaBetween(before, bound, [core])
    expect(delta.propertyEdits).toContain('decision d1 is now checked against the drawing')
    expect(deltaCountOf(delta)).toBeGreaterThan(0)
    expect(deltaBetween(readSnapshot(structuralSnapshot(bound), bound)!, drawing, [core]).propertyEdits).toContain('decision d1 is no longer checked against the drawing')
  })

  it('an unchanged reviewed drawing with a bound conflict reports no changes since review', () => {
    const bound = withBindings(paymentsDrawing([
      { id: 'svc-payments->db-payments', from: 'svc-payments', to: 'db-payments', props: { interaction: 'reads' } },
      { id: 'svc-reporting->db-payments', from: 'svc-reporting', to: 'db-payments', props: { interaction: 'writes' } },
    ]), [bindingFor()])
    const before = readSnapshot(structuralSnapshot(bound), bound)!
    const delta = deltaBetween(before, bound, [core])
    expect(delta.questions.new).toEqual([])
    expect(delta.questions.resolved).toEqual([])
    expect(deltaCountOf(delta)).toBe(0)
  })

  it('reports when an allowed binding becomes unresolved without a connection changing', () => {
    const bound = withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads')]), [bindingFor()])
    const changed = supersedeDecision(bound, 'd1', { statement: 'Allow Reporting too.' })
    expect(deltaSince(structuralSnapshot(bound), changed, [core]).propertyEdits).toEqual(['bound decision d1 is now superseded'])
    expect(deltaCountOf(deltaSince(structuralSnapshot(changed), changed, [core]))).toBe(0)
  })

  it('adding, editing, or removing an unread binding record counts as a change since review', () => {
    const drawing = paymentsDrawing()
    const base = readSnapshot(structuralSnapshot(drawing), drawing)!
    const v2 = withBindings(drawing, [{ ...bindingFor(), version: 2 }])
    const added = deltaBetween(base, v2, [core])
    expect(added.propertyEdits).toContain('decision binding record 0 could not be read and was added')
    expect(deltaCountOf(added)).toBeGreaterThan(0)

    const v2Snap = readSnapshot(structuralSnapshot(v2), v2)!
    const v2Edited = withBindings(drawing, [{ ...bindingFor({ serviceId: 'svc-reporting' }), version: 2 }])
    const changed = deltaBetween(v2Snap, v2Edited, [core])
    expect(changed.propertyEdits).toContain('decision binding record 0 changed')
    expect(deltaCountOf(changed)).toBeGreaterThan(0)

    const removed = deltaBetween(v2Snap, drawing, [core])
    expect(removed.propertyEdits).toContain('decision binding record 0 was removed')
    expect(deltaCountOf(removed)).toBeGreaterThan(0)

    // Key-order changes alone inside an unread record are not a change.
    const reordered = withBindings(drawing, [{ databaseId: 'db-payments', serviceId: 'svc-payments', decisionId: 'd1', version: 2 }])
    expect(deltaCountOf(deltaBetween(v2Snap, reordered, [core]))).toBe(0)
  })
})
