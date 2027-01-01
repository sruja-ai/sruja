import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import {
  addVariant, endOfIn, intoStep, recordedStepIn,
  removeStep, stepsOf, whatIfStep,
} from './flows.ts'
import { dropDiagramSteps, forget, repointBlocks, repointEdges, retainDiagramMarks } from './flowTargets.ts'
import { readFlows, resolveFlowDiagrams } from './flowsRead.ts'
import type { Flow, Step } from './types.ts'

const step = (id: string, fields: Partial<Step> = {}): Step => ({ id, type: 'process', caption: id, ...fields })
const flow = (...steps: Step[]): Flow => ({ id: 'flow', name: 'Submit order', steps })
const withFlow = (...steps: Step[]) => ({ ...model(), flows: [flow(...steps)] })

it('removes one parallel step without losing its peers, and removes the group when the last one is gone', () => {
  const primary = step('Place order')
  const audit = step('Write audit')
  const notify = step('Notify staff')
  const original = withFlow({ ...primary, parallel: [audit, notify] })

  const oneLeft = removeStep(original, 'flow', audit.id)
  expect(oneLeft.flows?.[0]?.steps).toEqual([{ ...primary, parallel: [notify] }])
  expect(removeStep(oneLeft, 'flow', notify.id).flows?.[0]?.steps).toEqual([primary])
  expect(removeStep(original, 'flow', 'already-removed')).toEqual(original)
})

it('names successive variants distinctly and leaves a variant of an empty scenario available for recording', () => {
  const empty = withFlow()
  const first = addVariant(empty, 'flow')
  const second = addVariant(first, 'flow')
  expect(second.flows?.map((own) => own.name)).toEqual([
    'Submit order', 'Submit order: what if?', 'Submit order: what if? 2',
  ])
  expect(stepsOf(second, second.flows![2]!)).toEqual([])
  expect(second.flows?.[2]?.base).toBeUndefined()
})

it('offers cache and queue drafts on those blocks, and declines unrelated or deleted targets', () => {
  const cache = model([node('cache', 'cache'), node('queue', 'queue'), node('api', 'service')])
  expect(whatIfStep(cache, step('read', { nodes: ['cache'] }), 'cache-misses', [core])).toMatchObject({ type: 'fallback', nodes: ['cache'] })
  expect(whatIfStep(cache, step('enqueue', { nodes: ['queue'] }), 'messages-pile-up', [core])).toMatchObject({ type: 'note', nodes: ['queue'] })
  expect(whatIfStep(cache, step('read', { nodes: ['api'] }), 'cache-misses', [core])).toBeUndefined()
  expect(whatIfStep(cache, step('read', { nodes: ['removed'] }), 'messages-pile-up', [core])).toBeUndefined()
})

it('continues recording from a simultaneous step in the same diagram, ignoring an identically named block elsewhere', () => {
  const detail = model([node('api', 'service'), node('db', 'database')], [edge('api', 'db', {}, 'read')])
  const current = flow(step('intro', {
    diagram: 'detail', edge: 'deleted',
    parallel: [
      step('read', { diagram: 'detail', edge: 'read', type: 'response' }),
      step('unrelated', { diagram: 'other', nodes: ['db'] }),
    ],
  }))
  expect(endOfIn({}, current, detail, 'detail')).toBe('api')
  expect(recordedStepIn({}, current, detail, 'db', 'detail')).toMatchObject({ type: 'message', edge: 'read', diagram: 'detail' })
  expect(intoStep(detail, 'deleted', 'detail')).toMatchObject({ caption: 'Inside deleted.', diagram: 'detail', into: true })
})

it('cleans removed diagram marks in a parallel group while preserving its captions and surviving targets', () => {
  const same = step('Audit', { diagram: 'detail', nodes: ['db'], actor: 'Auditor' })
  const gone = step('Report', { diagram: 'deleted', nodes: ['db'], failedNodes: ['cache'], edge: 'read', into: true })
  const parent = step('Request', { nodes: ['api'], parallel: [gone, same] })
  const original = withFlow(parent, step('Visit', { diagram: 'deleted', into: true, parallel: [step('Inside text')] }))
  expect(dropDiagramSteps(original, 'deleted').flows?.[0]?.steps).toEqual([
    { ...parent, parallel: [step('Report'), same] },
    step('Visit', { parallel: [step('Inside text')] }),
  ])
  expect(dropDiagramSteps(original, 'unknown')).toEqual(original)
})

it('prunes stale cross-diagram marks from main and simultaneous steps without touching matching ids at home', () => {
  const local = step('Home', { nodes: ['removed'], failedNodes: ['removed'], edge: 'gone' })
  const detail = step('Check', {
    diagram: 'detail', nodes: ['removed', 'db'], failedNodes: ['removed', 'db'], edge: 'gone',
    parallel: [step('Wait', { diagram: 'detail', nodes: ['removed'], failedNodes: ['removed'] })],
  })
  const unrelated = step('Elsewhere', { diagram: 'other', nodes: ['removed'] })
  const original = withFlow({ ...local, parallel: [detail, unrelated] }, step('Summary'))
  const scope = model([node('db', 'database')])
  const fixed = retainDiagramMarks(original, 'detail', scope)

  expect(fixed.flows?.[0]?.steps).toEqual([
    { ...local, parallel: [
      step('Check', { diagram: 'detail', nodes: ['db'], failedNodes: ['db'], parallel: [step('Wait', { diagram: 'detail' })] }),
      unrelated,
    ] },
    step('Summary'),
  ])
  expect(retainDiagramMarks(fixed, 'detail', scope)).toEqual(fixed)
})

it('applies home block and connection changes inside foreign parallel groups without changing the foreign marks', () => {
  const member = step('Home work', { nodes: ['old', 'steady'], failedNodes: ['old'], edge: 'old-link' })
  const foreign = step('Child work', { diagram: 'detail', nodes: ['old'], edge: 'old-link', parallel: [member] })
  const original = withFlow(foreign, step('Summary'))
  const redirected = repointEdges(repointBlocks(original, new Map([['old', 'steady']])), new Map([['old-link', 'new-link']]))
  expect(redirected.flows?.[0]?.steps).toEqual([
    { ...foreign, parallel: [step(member.id, { nodes: ['steady'], failedNodes: ['steady'], edge: 'new-link' })] },
    step('Summary'),
  ])
  const cleaned = forget(redirected, ['steady'], ['new-link'])
  expect(cleaned.flows?.[0]?.steps[0]).toEqual({ ...foreign, parallel: [step(member.id)] })
  expect(repointEdges(original, new Map([['unrelated', 'new-link']]))).toEqual(original)
})

it('defers foreign marks until their scope is known and salvages the captions of missing diagrams', () => {
  const home = model([node('api', 'service')])
  const warnings: string[] = []
  const inside = step('Read stock', { diagram: 'inside', nodes: ['db', 'stale'], failedNodes: ['db'], edge: 'read', into: true })
  const missing = step('Notify', { diagram: 'deleted', nodes: ['queue'], into: true })
  const flows = readFlows([flow(inside, { ...inside, id: 'read-again', parallel: [missing] })], home, warnings, { around: () => 'defer' })
  expect(flows?.[0]?.steps[0]).toEqual(inside)
  expect(warnings).toEqual([])

  const scope = model([node('db', 'database'), node('worker', 'service')], [edge('worker', 'db', {}, 'read')])
  const resolved = resolveFlowDiagrams({ ...home, flows }, (id) => id === 'inside' ? scope : undefined, warnings)
  const valid = { ...inside, nodes: ['db'] }
  expect(resolved.flows?.[0]?.steps).toEqual([valid, { ...valid, id: 'read-again', parallel: [step('Notify')] }])
  expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('stale'), expect.stringContaining('deleted')]))
})

it('keeps valid home marks on malformed diagram references and salvages valid foreign marks on standalone import', () => {
  const home = model([node('api', 'service')])
  const warnings: string[] = []
  const raw = [
    { ...step('Local'), diagram: '', nodes: ['api'], edge: 7 },
    { ...step('Foreign'), diagram: 'inside', nodes: [null, '', 'db'], failedNodes: [null, 'db'], edge: 'read' },
  ]
  expect(readFlows([{ ...flow(), steps: raw }], home, warnings)?.[0]?.steps).toEqual([
    step('Local', { nodes: ['api'] }),
    step('Foreign', { diagram: 'inside', nodes: ['db'], failedNodes: ['db'], edge: 'read' }),
  ])
  expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('diagram'), expect.stringContaining('connection')]))
})
