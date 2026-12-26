import { describe, expect, it } from 'vitest'
import { readFeedback, targetWords } from './feedbackRules.ts'

const startWith = (anchor: unknown) => ({
  action: 'start',
  linkMadeAt: '2026-12-26T12:00:00.000Z',
  version: 1,
  anchor,
  text: 'Check this step.',
})

const singleModelJson = (flows: unknown[] = [], extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    nodes: [{ id: 'api', name: 'API' }],
    edges: [],
    flows,
    ...extra,
  })

const bundleJson = (diagrams: unknown[]) => JSON.stringify({ diagrams })

const baseFlows = [
  {
    id: 'checkout',
    name: 'Checkout',
    steps: [
      { id: 's1', type: 'message', caption: 'Request' },
      { id: 's2', type: 'message', caption: 'Charge' },
      { id: 's3', type: 'response', caption: 'Confirm' },
    ],
  },
  {
    id: 'checkout-retry',
    name: 'Checkout retry',
    base: 'checkout',
    branchAfter: 's2',
    steps: [{ id: 's4', type: 'timeout', caption: 'Retry charge' }],
  },
]

describe('feedback scenario anchors', () => {
  it('accepts optional scenario on link and diagram anchors with strict keys and 128-codepoint ID limits', () => {
    const emoji128 = '😀'.repeat(128)
    const linkFlow = { kind: 'link', scenario: { flow: 'checkout' } }
    const linkStep = { kind: 'link', scenario: { flow: 'checkout', step: 's2' } }
    const diagramFlow = { kind: 'diagram', diagram: 'd1', scenario: { flow: emoji128 } }
    const diagramStep = { kind: 'diagram', diagram: 'd1', scenario: { flow: emoji128, step: emoji128 } }
    const plainLink = { kind: 'link' }
    const plainDiagram = { kind: 'diagram', diagram: 'd1' }

    for (const anchor of [plainLink, plainDiagram, linkFlow, linkStep, diagramFlow, diagramStep]) {
      expect(readFeedback(startWith(anchor))).toMatchObject({ action: 'start', anchor })
    }
  })

  it('rejects malformed scenario anchors, extra keys, wrong anchor kinds, and invalid IDs', () => {
    const invalidAnchors: unknown[] = [
      { kind: 'link', scenario: null },
      { kind: 'link', scenario: [] },
      { kind: 'link', scenario: 'checkout' },
      { kind: 'link', scenario: {} },
      { kind: 'link', scenario: { flow: '' } },
      { kind: 'link', scenario: { flow: '   ' } },
      { kind: 'link', scenario: { flow: 42 } },
      { kind: 'link', scenario: { flow: 'a'.repeat(129) } },
      { kind: 'link', scenario: { flow: '😀'.repeat(129) } },
      { kind: 'link', scenario: { flow: 'checkout', step: '' } },
      { kind: 'link', scenario: { flow: 'checkout', step: '   ' } },
      { kind: 'link', scenario: { flow: 'checkout', step: null } },
      { kind: 'link', scenario: { flow: 'checkout', step: 's'.repeat(129) } },
      { kind: 'link', scenario: { flow: 'checkout', step: '😀'.repeat(129) } },
      { kind: 'link', scenario: { flow: 'checkout', extra: 'x' } },
      { kind: 'link', scenario: { flow: 'checkout', step: 's1', extra: 'x' } },
      { kind: 'link', scenario: { flow: 'checkout' }, extra: 'x' },
      { kind: 'diagram', diagram: 'd1', scenario: { flow: 'checkout', extra: 'x' } },
      { kind: 'diagram', diagram: 'd1', scenario: { flow: 'checkout' }, extra: 'x' },
      { kind: 'diagram', diagram: '', scenario: { flow: 'checkout' } },
      { kind: 'block', id: 'api', diagram: null, scenario: { flow: 'checkout' } },
      { kind: 'connection', id: 'e1', diagram: null, scenario: { flow: 'checkout' } },
      { kind: 'question', diagram: null, question: 'q1', scenario: { flow: 'checkout' } },
    ]

    for (const anchor of invalidAnchors) {
      expect(readFeedback(startWith(anchor)), JSON.stringify(anchor)).toBe('word')
    }
  })

  it('formats published flow and step targetWords for single models and bundles including variant prefixes', () => {
    const single = singleModelJson(baseFlows)
    const bundle = bundleJson([
      { id: 'd1', name: 'Orders', model: { nodes: [{ id: 'api', name: 'API' }], edges: [], flows: baseFlows } },
    ])

    expect(targetWords(single, { kind: 'link' })).toBe('Whole link')
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'checkout' } })).toBe('Checkout')
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'checkout', step: 's2' } })).toBe('Step 2 · Checkout')
    // Variant inherits [s1, s2] from checkout, then plays its own [s4]; s3 is excluded.
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'checkout-retry' } })).toBe('Checkout retry')
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'checkout-retry', step: 's2' } })).toBe('Step 2 · Checkout retry')
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'checkout-retry', step: 's4' } })).toBe('Step 3 · Checkout retry')
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'checkout-retry', step: 's3' } })).toBeNull()

    expect(targetWords(bundle, { kind: 'diagram', diagram: 'd1' })).toBe('Orders')
    expect(targetWords(bundle, { kind: 'diagram', diagram: 'd1', scenario: { flow: 'checkout' } })).toBe('Checkout')
    expect(targetWords(bundle, { kind: 'diagram', diagram: 'd1', scenario: { flow: 'checkout-retry', step: 's4' } })).toBe('Step 3 · Checkout retry')
  })

  it('enforces single-model link vs bundle diagram scope and rejects missing, blank, or ambiguous IDs', () => {
    const single = singleModelJson(baseFlows)
    const bundle = bundleJson([
      { id: 'd1', name: 'Orders', model: { nodes: [{ id: 'api', name: 'API' }], edges: [], flows: baseFlows } },
    ])

    // Scope mismatch: link+scenario is single-model only, diagram+scenario is bundle only.
    expect(targetWords(bundle, { kind: 'link', scenario: { flow: 'checkout' } })).toBeNull()
    expect(targetWords(single, { kind: 'diagram', diagram: 'd1', scenario: { flow: 'checkout' } })).toBeNull()

    // Missing IDs and blank flow name.
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'missing' } })).toBeNull()
    expect(targetWords(single, { kind: 'link', scenario: { flow: 'checkout', step: 'missing' } })).toBeNull()
    expect(targetWords(bundle, { kind: 'diagram', diagram: 'missing', scenario: { flow: 'checkout' } })).toBeNull()
    expect(targetWords(singleModelJson([{ id: 'blank', name: '   ', steps: [] }]), { kind: 'link', scenario: { flow: 'blank' } })).toBeNull()

    // Ambiguous flow ID.
    const dupFlow = singleModelJson([
      { id: 'dup', name: 'First', steps: [{ id: 's1', type: 'message', caption: 'A' }] },
      { id: 'dup', name: 'Second', steps: [{ id: 's1', type: 'message', caption: 'B' }] },
    ])
    expect(targetWords(dupFlow, { kind: 'link', scenario: { flow: 'dup' } })).toBeNull()
    expect(targetWords(dupFlow, { kind: 'link', scenario: { flow: 'dup', step: 's1' } })).toBeNull()

    // Ambiguous step ID inside a single flow and across inherited variant prefix.
    const dupStep = singleModelJson([
      {
        id: 'f1',
        name: 'Flow',
        steps: [
          { id: 's1', type: 'message', caption: 'A' },
          { id: 's1', type: 'message', caption: 'B' },
        ],
      },
      {
        id: 'v1',
        name: 'Variant',
        base: 'f1',
        branchAfter: 's1',
        steps: [{ id: 's1', type: 'timeout', caption: 'Repeat' }],
      },
    ])
    expect(targetWords(dupStep, { kind: 'link', scenario: { flow: 'f1', step: 's1' } })).toBeNull()
    expect(targetWords(dupStep, { kind: 'link', scenario: { flow: 'v1', step: 's1' } })).toBeNull()

    // Ambiguous diagram ID in bundle.
    const dupDiagram = bundleJson([
      { id: 'd1', name: 'Orders', model: { nodes: [], edges: [], flows: baseFlows } },
      { id: 'd1', name: 'Orders copy', model: { nodes: [], edges: [], flows: baseFlows } },
    ])
    expect(targetWords(dupDiagram, { kind: 'diagram', diagram: 'd1', scenario: { flow: 'checkout' } })).toBeNull()
  })
})

it('rejects a step id already used by a parallel action in another scenario', () => {
  const other = { id: 'other', name: 'Other', steps: [{ id: 'intro', parallel: [{ id: 's2' }] }] }
  expect(targetWords(singleModelJson([other, ...baseFlows]), { kind: 'link', scenario: { flow: 'checkout', step: 's2' } })).toBeNull()
})
