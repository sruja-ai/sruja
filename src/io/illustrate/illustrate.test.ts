import { describe, expect, it } from 'vitest'
import sample from '../../../docs/examples/checkout-incident.json?raw'
import published from '../../../docs/images/checkout-review.svg?raw'
import { parseModel } from '../../model/validate.ts'
import { core } from '../../packs/core/manifest.ts'
import { askedBy, edge, model, node } from '../../testing/fixtures.ts'
import { retryBound } from '../../rules/types.ts'
import { illustrateRetries } from './retries.ts'
import { illustrateDiagram } from './diagram.ts'

describe('a review animated from the live retry bound', () => {
  it('reproduces the README from the imported checkout and leaves the original intact', async () => {
    const result = await parseModel(JSON.parse(sample), [core])
    if (!result.ok) throw Error(result.errors.join(', '))
    const before = structuredClone(result.model)
    const finding = askedBy('core-retry-amplification', result.model)[0]!
    const exported = illustrateRetries(result.model, [core], finding)!
    expect(exported.svg).toEqual(published)
    expect(exported.description).toContain('Up to 9 calls → 3')
    expect(exported.svg).not.toContain('Card processor')
    expect(result.model).toEqual(before)
    const still = illustrateRetries(result.model, [core], finding, false)!
    expect(still.svg).not.toContain('<animate')
    expect(still.svg).toContain('0 retries')
  })

  it('uses the selected chain regardless of ordering, and qualifies uncertain values', () => {
    const m = model(
      [node('C', 'queue'), node('B', 'service'), node('A', 'client')],
      [edge('B', 'C', { retries: 1 }), edge('A', 'B', { retries: 3 })],
    )
    const f = askedBy('core-retry-amplification', m)[0]!
    const result = illustrateRetries(m, [core], { ...f, [retryBound]: { ...f[retryBound]!, unconfirmed: true } })!
    expect(result.description).toContain('A → B → C. Up to 8 calls → 4')
    expect(result.svg).toContain('Unconfirmed inputs')
    expect(result.svg).not.toContain('Checkout')
  })

  it('keeps long paths bounded and checks what is left on the rest of the path', () => {
    const m = model(
      ['A', 'B', 'C', 'D'].map((id) => node(id, 'service')),
      [edge('A', 'B', { retries: 2 }), edge('B', 'C', { retries: 2 }), edge('C', 'D', { retries: 19 })],
    )
    const f = askedBy('core-retry-amplification', m).find((f) => f.targetId === 'C->D')!
    const result = illustrateRetries(m, [core], f)!
    expect(result.description).toContain('Up to 180 calls → 9')
    expect(result.description).toContain('Other stacked retries remain')
    expect(result.svg).toContain('Sampled requests')
    expect(result.svg.length).toBeLessThan(60000)
    expect(illustrateRetries(m, [core], { ...f, targetId: 'deleted' })).toBeUndefined()
  })
})

describe('isometric views', () => {
  it('does not execute or expose editor data in exported files', () => {
    const m = model(
      [
        { ...node('A', 'client'), name: '</text><script>alert(1)</script>&', notes: 'private' },
        node('B', 'database', { password: 'private' }),
        node('private', 'note'),
      ],
      [edge('A', 'B')],
    )
    const svg = illustrateDiagram(m, 'home', '" onload="bad\u0000')!.svg
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).not.toMatch(/<script|private|" onload="/)
    expect(svg).not.toContain('\u0000')
    expect(svg).toContain('prefers-reduced-motion')
    expect(svg).toContain('animateMotion')
    expect(illustrateDiagram(m, 'home', 'Orders', undefined, false)!.svg).not.toContain('<animate')
    expect(illustrateDiagram(model(), 'home', 'Empty')).toBeUndefined()
  })

  it('avoids inventing traffic for structural links', () => {
    const m = model([node('A', 'service'), node('B', 'service')], [edge('A', 'B', { interaction: 'depends' })])
    expect(illustrateDiagram(m, 'home', 'Map')!.seconds).toBe(0)
  })

  it('plays only the requested scenario, including failures, retries and responses', () => {
    const m = model([node('A', 'service'), node('B', 'externalSystem'), node('private', 'service')], [edge('A', 'B'), edge('A', 'private')])
    const flow = {
      id: 'f',
      name: 'Resilience',
      steps: (
        [
          { id: 'a', type: 'timeout', edge: 'A->B', caption: 'No reply', failedNodes: ['B'] },
          { id: 'b', type: 'retry', edge: 'A->B', caption: 'Try again' },
          { id: 'c', type: 'response', edge: 'A->B', caption: 'Back online' },
        ] as const
      ).map((s) => ({ ...s, failedNodes: 'failedNodes' in s ? [...s.failedNodes] : [] })),
    }
    const view = illustrateDiagram(m, 'home', 'private', flow)!
    expect(view.svg).not.toContain('private')
    expect(view.svg).toContain('No reply')
    expect(view.svg).toContain('0.62')
    expect(view.svg).toContain('0.85')
    expect(view.svg).toContain('keyPoints="1;1;0;0"')
    expect(
      illustrateDiagram(m, 'home', 'private', {
        ...flow,
        steps: Array.from({ length: 30 }, (_, i) => ({ ...flow.steps[0]!, id: String(i) })),
      }),
    ).toBeUndefined()
  })
})
