import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Model, ModelNode } from '../model/types.ts'
import { createRegistry } from '../packs/registry.ts'
import type { PackManifest } from '../packs/types.ts'
import { mergeFindings, runRules } from '../rules/engine.ts'
import type { Rule } from '../rules/types.ts'
import { findingKey } from '../rules/types.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { FindingCard } from './FindingCard.tsx'
import { Findings } from './Findings.tsx'
import { DeploymentAssumptions } from './ReviewSections.tsx'

const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const visibleWords = (html: string) =>
  words(html.replace(/<span class="visually-hidden">[\s\S]*?<\/span>/g, ''))
const kindSpans = (html: string) =>
  [...html.matchAll(/<span class="finding__kind"[^>]*>(?:<span class="visually-hidden">[\s\S]*?<\/span>)?[\s\S]*?<\/span>/g)].map((m) => m[0])

const service = (id: string, name: string): ModelNode => ({
  ...node(id, 'service', { instances: 2, stateless: true, autoscaling: true }),
  name,
})
const call = (from: string, to: string, timeoutMs: number) =>
  edge(from, to, { interaction: 'call', call: 'sync', timeoutMs, retries: 0, circuitBreaker: false })

function renderCard(question: ReturnType<typeof mergeFindings>[number], about: string, opts: { putAside?: boolean; quietAdvisory?: boolean } = {}) {
  return renderToStaticMarkup(
    <FindingCard
      open={false}
      onToggle={() => undefined}
      question={question}
      about={about}
      putAside={opts.putAside}
      quietAdvisory={opts.quietAdvisory}
      nameOf={(id) => id}
      leave={() => undefined}
    />,
  )
}

async function openWithRule(rule: Rule, drawing: Model) {
  const pack: PackManifest = { id: 'one', name: 'One', version: '1.0.0', description: '', palette: [], edges: { defaults: {}, props: [] }, rules: [rule] }
  useDiagram.setState(createInitialState(createRegistry([{ folder: 'one', load: () => Promise.resolve(pack) }])), true)
  await useDiagram.getState().open(drawing)
  useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'full' })
  return pack
}

describe('FindingCard CI blocking copy (#848)', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'full', reviewDeploymentOpen: false })
  })

  it('uses a short suggestion label when no checks are blocked and keeps the technical term on hover', async () => {
    const advisoryOnly: Rule = {
      id: 'advisory-only',
      severity: 'warn',
      question: 'Who owns this?',
      why: 'Ownership matters.',
      evaluate: ({ raise, nodes }) => raise(nodes),
    }
    await openWithRule(
      advisoryOnly,
      model([node('alpha', 'service'), node('beta', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]),
    )

    const spans = kindSpans(renderToStaticMarkup(<Findings />))
    expect(spans.length).toBeGreaterThan(0)
    for (const kind of spans) {
      expect(visibleWords(kind)).toBe('Suggestion')
      expect(words(kind)).toBe('Suggestion')
      expect(kind).toContain('title="Does not block CI · advisory"')
      expect(kind).not.toContain('visually-hidden')
    }
  })

  it('keeps the check outcome by default on standalone FindingCard and hides only when quietAdvisory is set for an advisory', async () => {
    const advisoryOnly: Rule = {
      id: 'advisory-only',
      severity: 'warn',
      question: 'Who owns this?',
      why: 'Ownership matters.',
      evaluate: ({ raise, nodes }) => raise(nodes),
    }
    const pack = await openWithRule(advisoryOnly, model([node('alpha', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))
    const [question] = mergeFindings(runRules(useDiagram.getState().model, [pack]))

    const defaultKind = kindSpans(renderCard(question!, 'alpha'))[0]!
    expect(visibleWords(defaultKind)).toBe('Suggestion · does not block checks')
    expect(defaultKind).not.toContain('visually-hidden')

    const quietKind = kindSpans(renderCard(question!, 'alpha', { quietAdvisory: true }))[0]!
    expect(visibleWords(quietKind)).toBe('Suggestion')
    expect(words(quietKind)).toBe('Suggestion')
    expect(quietKind).toContain('title="Does not block CI · advisory"')
  })

  it('shows the check outcome on both advisory and invariant cards in mixed reviews', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(
      model(
        [service('patient', 'Patient'), service('hasty', 'Hasty'), service('orders', 'Orders'), service('payments', 'Payments'), service('ledger', 'Ledger')],
        [call('patient', 'orders', 5000), call('hasty', 'orders', 100), call('orders', 'payments', 10000), call('orders', 'ledger', 1000)],
      ),
    )

    const spans = kindSpans(renderToStaticMarkup(<Findings />))
    expect(spans.map(visibleWords)).toEqual(['Rule broken · blocks checks', 'Suggestion · does not block checks'])
    for (const kind of spans) {
      expect(kind).not.toContain('visually-hidden')
      expect(kind).toContain('title=')
    }
  })

  it('keeps the check outcome on advisory cards when the only invariant on the diagram is put aside', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(
      model(
        [service('patient', 'Patient'), service('hasty', 'Hasty'), service('orders', 'Orders'), service('payments', 'Payments'), service('ledger', 'Ledger')],
        [call('patient', 'orders', 5000), call('hasty', 'orders', 100), call('orders', 'payments', 10000), call('orders', 'ledger', 1000)],
      ),
    )
    const invariantFinding = useDiagram.getState().findings.find((finding) => finding.kind === 'invariant')!
    useDiagram.getState().setDismissed([findingKey(invariantFinding)], true)

    const spans = kindSpans(renderToStaticMarkup(<Findings />))
    expect(spans.map(visibleWords)).toEqual(['Suggestion · does not block checks'])
    expect(spans[0]).not.toContain('visually-hidden')
  })

  it('keeps the check outcome when only an unverified invariant is present', async () => {
    const mixed: Rule = {
      id: 'mixed-unverified',
      severity: 'warn',
      kind: 'advisory',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [
        ...raise([nodes[0]!]),
        ...raise([nodes[1]!], { kind: 'invariant', outcome: 'unverified' }),
      ],
    }
    await openWithRule(
      mixed,
      model([node('alpha', 'service'), node('beta', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]),
    )

    const spans = kindSpans(renderToStaticMarkup(<Findings />))
    expect(spans.map(visibleWords)).toEqual(['Suggestion · does not block checks', 'Needs confirmation · blocks checks'])
  })

  it('keeps the check outcome when an invariant is answered, and never quiets an invariant even if quietAdvisory is set', async () => {
    const mixed: Rule = {
      id: 'mixed-answered',
      severity: 'warn',
      kind: 'advisory',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [
        ...raise([nodes[0]!]),
        ...raise([nodes[1]!], { kind: 'invariant' }),
      ],
    }
    const pack = await openWithRule(
      mixed,
      model([node('alpha', 'service'), node('beta', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]),
    )
    const invariant = mergeFindings(runRules(useDiagram.getState().model, [pack])).find((card) => card.kind === 'invariant')!
    useDiagram.getState().addComment(`one:mixed-answered:${invariant.findings[0]!.targetId}`, 'Asha', 'Tracked.')

    const spans = kindSpans(renderToStaticMarkup(<Findings />))
    expect(spans.map(visibleWords)).toEqual(['Suggestion · does not block checks', 'Rule broken · blocks checks'])

    const invKind = kindSpans(renderCard(invariant, 'beta', { quietAdvisory: true }))[0]!
    expect(visibleWords(invKind)).toBe('Rule broken · blocks checks')
    expect(invKind).not.toContain('visually-hidden')
  })

  it('forwards quietAdvisory through DeploymentAssumptions to FindingCard', async () => {
    const depRule: Rule = {
      id: 'dep-only',
      severity: 'warn',
      kind: 'advisory',
      question: 'Single instance?',
      why: 'Runtime sizing.',
      evaluate: ({ raise, nodes }) => raise(nodes),
    }
    const pack = await openWithRule(depRule, model([node('svc1', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))
    const cards = mergeFindings(runRules(useDiagram.getState().model, [pack]))
    const html = renderToStaticMarkup(
      <DeploymentAssumptions
        count={cards.length}
        expanded
        cards={cards}
        model={useDiagram.getState().model}
        packs={[pack]}
        severalPacks={false}
        quietAdvisory
        reviewOpen={[]}
        focus={null}
        nameOf={(id) => id}
        aboutOf={() => 'svc1'}
        packOf={() => 'One'}
        wordsFor={() => undefined}
        leaveFrom={() => () => undefined}
      />,
    )

    const spans = kindSpans(html)
    expect(spans).toHaveLength(1)
    expect(visibleWords(spans[0]!)).toBe('Suggestion')
    expect(words(spans[0]!)).toBe('Suggestion')
  })
})
