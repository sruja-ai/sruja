import { describe, expect, it } from 'vitest'
import { retain } from '../live/retain.ts'
import { sharedModel } from '../model/sharedModel.ts'
import type { Evidence, Model } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { decision } from '../testing/policyRecords.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { unpublishedChangesOf } from './unpublishedChanges.ts'

const drawing = (over: Partial<Model> = {}): Model => ({ ...model([node('api', 'service'), node('db', 'database')], [edge('api', 'db', {}, 'e1')]), ...over })
const kept = (of: Model, id = 'd1'): StoredDiagram => ({ id, name: 'Orders', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: of })
const withEvidence = (entry: Evidence, of = drawing()): Model => ({ ...of, nodes: of.nodes.map((one) => (one.id === 'api' ? { ...one, evidence: { instances: entry } } : one)) })
const bundleText = (diagrams: readonly StoredDiagram[]) =>
  JSON.stringify({ version: 2, systems: [], diagrams: diagrams.map(({ id, name, systemId, parent, model: of }) => ({ id, name, systemId, parent, model: of })) })

/** The record a publish of this drawing leaves. `includesEvidence` is left out of a record from an older release. */
const publishedAs = (of: Model, evidence: boolean) => ({ diagramJson: bundleText([kept(sharedModel(of, evidence))]), includesEvidence: evidence })
const publishedByOlderRelease = (of: Model, evidence: boolean) => ({ diagramJson: publishedAs(of, evidence).diagramJson })

const HUMAN: Evidence = { origin: 'human', actor: 'Asha', at: '2026-01-01T00:00:00Z' }
const GUESS: Evidence = { origin: 'inferred', tool: 'scan', confidence: 0.4 }
const WITH_EVIDENCE: [string, Model][] = [
  ['a known value', withEvidence(HUMAN)],
  ['an unconfirmed guess', withEvidence(GUESS)],
  ['a connection', drawing({ edges: [{ ...edge('api', 'db', {}, 'e1'), evidence: { '': HUMAN } }] })],
  ['a policy decision', drawing({ policyRecords: [decision({ target: 'db' })] })],
]

describe('unpublishedChangesOf', () => {
  it.each(WITH_EVIDENCE)('finds nothing straight after a publish, with or without the evidence of %s', (_what, of) => {
    expect(unpublishedChangesOf(publishedAs(of, false), [kept(of)])).toBe(0)
    expect(unpublishedChangesOf(publishedAs(of, true), [kept(of)])).toBe(0)
  })

  it.each(WITH_EVIDENCE.filter(([what]) => what !== 'an unconfirmed guess'))('counts added evidence of %s only when the publish included evidence', (_what, of) => {
    expect(unpublishedChangesOf(publishedAs(drawing(), false), [kept(of)])).toBe(0)
    expect(unpublishedChangesOf(publishedAs(drawing(), true), [kept(of)])).toBe('changed')
  })

  it('reports a confirmed guess, since a copy without evidence still tells which guesses are unconfirmed', () => {
    const confirmed = withEvidence({ ...GUESS, confirmedBy: 'Asha', confirmedAt: '2026-01-02T00:00:00Z' })

    expect(unpublishedChangesOf(publishedAs(withEvidence(GUESS), false), [kept(confirmed)])).toBe('changed')
  })

  it('still counts a change to the drawing itself when evidence was left out', () => {
    const before = withEvidence(HUMAN)
    const after = { ...before, nodes: [...before.nodes, node('queue', 'queue')] }

    expect(unpublishedChangesOf(publishedAs(before, false), [kept(after)])).toBe(1)
  })

  it('still reports a drawing that was added beneath, or taken away', () => {
    const of = withEvidence(HUMAN)

    expect(unpublishedChangesOf(publishedAs(of, false), [kept(of), kept(drawing(), 'd2')])).toBe('changed')
    expect(unpublishedChangesOf(publishedAs(of, false), [])).toBe('changed')
  })

  it('leaves out links to outside records, which no publish carries', () => {
    const linked = drawing({ externalLinks: [{ url: 'https://example.com/1' }] })

    expect(unpublishedChangesOf(publishedAs(linked, false), [kept(linked)])).toBe(0)
    expect(unpublishedChangesOf(publishedAs(linked, true), [kept(linked)])).toBe(0)
  })

  it.each(['{"diagrams":[null]}', '{"diagrams":[{"id":"d1","model":{}}]}', bundleText([kept(drawing()), kept(drawing())]), '', '{', 'null', '{"nodes":[],"edges":[]}'])('makes no claim when the record has no usable list of drawings, case %#', (diagramJson) => {
    expect(unpublishedChangesOf({ diagramJson }, [kept(drawing())])).toBeUndefined()
  })
})

describe('unpublishedChangesOf, for a record that does not say whether evidence went out', () => {
  it('finds nothing when the evidence went out and is the same now', () => {
    const of = withEvidence(HUMAN)

    expect(unpublishedChangesOf(publishedByOlderRelease(of, true), [kept(of)])).toBe(0)
  })

  it('does not call the diagram published when it has evidence that the link does not', () => {
    // Left out of the publish, or added after a publish that included evidence: the record cannot tell which.
    for (const [, of] of WITH_EVIDENCE) expect(unpublishedChangesOf(publishedByOlderRelease(drawing(), true), [kept(of)])).toBe('changed')
  })

  it('finds nothing when the link carries all that is kept, even parts that are left out today', () => {
    const linked = drawing({ externalLinks: [{ url: 'https://example.com/1' }] })

    expect(unpublishedChangesOf({ diagramJson: bundleText([kept(linked)]) }, [kept(linked)])).toBe(0)
    // Taking the link away is a change, since the published copy still has it.
    expect(unpublishedChangesOf({ diagramJson: bundleText([kept(linked)]) }, [kept(drawing())])).toBe('changed')
  })
})

it('ignores missing optional fields after publishing retained live edits but still counts a subsequent rename', () => {
  const before = drawing()
  const edited = retain(before, { ...before, nodes: [...before.nodes, node('guest', 'service')] })
  const record = publishedAs(edited, false)
  expect(unpublishedChangesOf(record, [kept(edited)])).toBe(0)
  const renamed = { ...edited, nodes: edited.nodes.map(n => n.id === 'guest' ? { ...n, name: 'Updated' } : n) }
  expect(unpublishedChangesOf(record, [kept(renamed)])).toBe(1)
})
