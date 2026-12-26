import { describe, expect, it } from 'vitest'
import { parseModel } from '../model/validate.ts'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { compareDesigns, diffDesigns, summarizeChanges } from './compare.ts'
import { deltaBetween, deltaCountOf, deltaSince, structuralSnapshot } from './reviewDelta.ts'
import { drawingDifferences } from './drawingDifferences.ts'
import { changeSummaryOf } from './changeSummary.ts'
import { bundleText, importDiagram } from './importExport.ts'
import { stored } from '../testing/fixtures.ts'

const QUESTION = 'What happens when retries stack on retries?'
const exampleText = import.meta.glob('../../docs/examples/checkout-retries.json', { eager: true, query: '?raw', import: 'default' })['../../docs/examples/checkout-retries.json'] as string

/** The checkout example with other retry counts. `undefined` removes the count, as a partial import does. */
async function checkout(counts: Record<string, number | undefined> = {}): Promise<Model> {
  const drawing = JSON.parse(exampleText) as Model
  for (const edge of drawing.edges) {
    if (!(edge.id in counts)) continue
    if (counts[edge.id] === undefined) delete edge.props.retries
    else edge.props.retries = counts[edge.id]!
  }
  const read = await parseModel(drawing, [core])
  if (!read.ok) throw new Error(read.errors.join('; '))
  return read.model
}

/** The same change as the CLI and the compare sheet read it, and as the review since a saved baseline reads it. */
function outcomeOf(before: Model, after: Model) {
  const said = compareDesigns(before, after, [core], [core])
  const delta = deltaSince(structuralSnapshot(before), after, [core])
  const compared = { settled: said.settled.map((one) => one.question), unverified: said.unverified.map((one) => one.question), added: said.added.map((one) => one.question) }
  expect({ settled: delta.questions.resolved, unverified: delta.questions.unverified, added: delta.questions.new }).toEqual(compared)
  return compared
}

describe('a retry count that is no longer recorded', () => {
  it.each([
    ['the inner count is omitted', { e2: undefined }],
    ['the outer count is omitted', { e1: undefined }],
    ['both counts are omitted', { e1: undefined, e2: undefined }],
    ['the inner count is omitted and the outer one lowered, but not enough', { e1: 1, e2: undefined }],
  ])('leaves the question unverified when %s', async (_case, counts) => {
    expect(outcomeOf(await checkout(), await checkout(counts))).toEqual({ settled: [], unverified: [QUESTION], added: [] })
  })

  it.each([
    ['the inner count is set to 0', { e2: 0 }],
    ['the outer count is set to 0 while the inner one is omitted', { e1: 0, e2: undefined }],
  ])('settles the question when %s', async (_case, counts) => {
    expect(outcomeOf(await checkout(), await checkout(counts))).toEqual({ settled: [QUESTION], unverified: [], added: [] })
  })

  it('settles the question when the connection itself is removed', async () => {
    const before = await checkout()
    const after = { ...before, edges: before.edges.filter((edge) => edge.id !== 'e2') }
    expect(outcomeOf(before, after)).toMatchObject({ settled: [QUESTION], unverified: [] })
  })

  it('says nothing about an unchanged diagram, or one that never recorded the count', async () => {
    const nothing = { settled: [], unverified: [], added: [] }
    expect(outcomeOf(await checkout(), await checkout())).toEqual(nothing)
    expect(outcomeOf(await checkout({ e2: undefined }), await checkout({ e2: undefined }))).toEqual(nothing)
    expect(outcomeOf(await checkout({ e2: undefined }), await checkout({ e2: 0 }))).toEqual(nothing)
    expect(outcomeOf(await checkout({ e2: 0 }), await checkout({ e2: undefined }))).toEqual(nothing)
  })

  it('asks the question as new when the count is restored', async () => {
    for (const from of [0, undefined]) {
      expect(outcomeOf(await checkout({ e2: from }), await checkout())).toEqual({ settled: [], unverified: [], added: [QUESTION] })
    }
  })

  it('stays unverified when a block on the path is renamed in the same change', async () => {
    const after = await checkout({ e2: undefined })
    const renamed = { ...after, nodes: after.nodes.map((node) => (node.id === 's3' ? { ...node, name: 'Billing' } : node)) }
    expect(outcomeOf(await checkout(), renamed)).toEqual({ settled: [], unverified: [QUESTION], added: [] })
  })

  it('is said in the change lines, the review count and the pull request summary', async () => {
    const [before, after] = [await checkout(), await checkout({ e2: undefined })]
    const lines = summarizeChanges(diffDesigns(before, after), compareDesigns(before, after, [core], [core]), (id) => after.nodes.find((node) => node.id === id)?.name ?? id)
    expect(lines).toEqual(['Orders → Payments: retries', `1 unverified, a retry count is no longer recorded: "${QUESTION}"`])
    expect(deltaCountOf(deltaBetween(before, after, [core]))).toBe(2)
    expect(changeSummaryOf(before, after, [core])).toContain(`### Unverified questions\n\nA retry count is no longer recorded. Record it, including 0, to settle these.\n- ${QUESTION}`)
  })

  it('is shown as not set beside the earlier count', async () => {
    const retriesBetween = async (e2: number | undefined) => {
      const [mine, other] = [await checkout(), await checkout({ e2 })]
      return drawingDifferences({ model: mine, packs: [core] }, { model: other, packs: [core] }).changed.flatMap((row) => row.changes)
    }
    expect(await retriesBetween(undefined)).toEqual([{ label: 'Retries', before: '2', after: 'not set' }])
    expect(await retriesBetween(0)).toEqual([{ label: 'Retries', before: '2', after: '0' }])
  })

  it('stays apart from an explicit 0 when the diagram is exported and imported', async () => {
    for (const [count, kept] of [[undefined, {}], [0, { retries: 0 }]] as const) {
      const text = bundleText([{ ...stored('checkout', 'Checkout', []), model: await checkout({ e2: count }) }])
      const read = await importDiagram(text)
      if (!read.ok) throw new Error(read.errors.join('; '))
      const props = read.model.edges.find((edge) => edge.id === 'e2')!.props
      expect('retries' in props ? { retries: props.retries } : {}).toEqual(kept)
    }
  })
})

describe('a connection imported again under another id', () => {
  /** Gives connections new ids, as an import that numbers them afresh does. */
  const withIds = (drawing: Model, ids: Record<string, string>): Model => ({ ...drawing, edges: drawing.edges.map((edge) => ({ ...edge, id: ids[edge.id] ?? edge.id })) })
  const unverified = { settled: [], unverified: [QUESTION], added: [] }
  const settled = { settled: [QUESTION], unverified: [], added: [] }

  it('records the ID change without resolving and reopening the saved question', async () => {
    const before = await checkout()
    const after = withIds(before, { e2: 'new' })
    expect(outcomeOf(before, after)).toEqual({ settled: [], unverified: [], added: [] })
    expect(deltaSince(structuralSnapshot(before), after, [core]).connections).toEqual(['Orders → Payments: ID e2 → new'])
    expect(outcomeOf(before, withIds(before, { e1: 'e2', e2: 'e1' }))).toEqual({ settled: [], unverified: [], added: [] })
  })

  it.each([
    ['downstream', { e2: undefined }, { e2: 'new2' }],
    ['upstream', { e1: undefined }, { e1: 'new1' }],
    ['downstream, with the count lost upstream', { e1: undefined }, { e2: 'new2' }],
    ['both', { e1: undefined, e2: undefined }, { e1: 'new1', e2: 'new2' }],
    ['the two ids swapped', { e2: undefined }, { e1: 'e2', e2: 'e1' }],
  ])('leaves the question unverified when a count is lost: %s', async (_case, counts, ids) => {
    expect(outcomeOf(await checkout(), withIds(await checkout(counts), ids))).toEqual(unverified)
  })

  it.each([
    ['downstream', { e2: 0 }, { e2: 'new2' }],
    ['upstream', { e1: 0 }, { e1: 'new1' }],
  ])('settles the question when the new connection says 0: %s', async (_case, counts, ids) => {
    expect(outcomeOf(await checkout(), withIds(await checkout(counts), ids))).toEqual(settled)
  })

  /** The example with these connections from Orders to Payments in place of e2. */
  const withInner = async (counts: Record<string, number | undefined>): Promise<Model> => {
    const drawing = await checkout()
    const [outer, inner] = drawing.edges as [Model['edges'][number], Model['edges'][number]]
    const { retries: _retries, ...props } = inner.props
    return { ...drawing, edges: [outer, ...Object.entries(counts).map(([id, retries]) => ({ ...inner, id, props: retries === undefined ? props : { ...props, retries } }))] }
  }

  it('settles the question when the connection is deleted and a parallel one keeps its id', async () => {
    for (const other of [0, undefined]) {
      expect(outcomeOf(await withInner({ e2: 2, e3: other }), await withInner({ e3: other }))).toEqual(settled)
    }
  })

  it('settles nothing while parallel connections leave open which of them had the count', async () => {
    expect(outcomeOf(await withInner({ e2: 2, e3: 0 }), await withInner({ a: 0, b: undefined }))).toEqual(unverified)
    expect(outcomeOf(await withInner({ e2: 2, e3: 0 }), await withInner({ a: undefined }))).toEqual(unverified)
    expect(outcomeOf(await withInner({ e2: 2 }), await withInner({ a: undefined, b: 0 }))).toEqual(unverified)
    // No reading of these brings the question back: every new connection says 0, or none of the old ones retried.
    expect(outcomeOf(await withInner({ e2: 2, e3: 0 }), await withInner({ a: 0, b: 0 }))).toEqual(settled)
    expect(outcomeOf(await withInner({ e2: 0, e3: 0 }), await withInner({ a: undefined, b: undefined }))).toEqual({ settled: [], unverified: [], added: [] })
  })

  it('does not match connections between other blocks', async () => {
    const before = await checkout()
    const after = await checkout({ e2: undefined })
    const moved = { ...after, edges: after.edges.map((edge) => (edge.id === 'e2' ? { ...edge, id: 'new2', from: 's1' } : edge)) }
    expect(outcomeOf(before, moved)).toEqual(settled)
  })
})
