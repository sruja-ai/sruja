import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', () => ({ useReactFlow: () => ({}) }))

import { core } from '../packs/core/manifest.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { PacksPanel } from './PacksPanel.tsx'

describe('the Production readiness profile (roadmap #165)', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([node('svc1', 'service'), node('job1', 'job')]), packs: [core] })
    useUi.setState({ toasts: [] })
  })

  it('is offered as one switch beside the questions it covers', () => {
    const said = renderToStaticMarkup(<PacksPanel />)

    expect(said).toContain('Production readiness')
    expect(said).toContain('Where is the runbook?')
    expect(said).toContain('Where can you check this service’s health?')
  })

  it('switching it on asks the three questions; switching it off leaves each other choice as it was', () => {
    // Another optional rule, chosen on its own before the profile is touched.
    useDiagram.getState().setRuleEnabled('core-call-loop', true)

    useDiagram.getState().setReadinessProfile(true)
    const enabled = useDiagram.getState().model.enabledRules ?? []
    expect(enabled).toEqual(expect.arrayContaining(['core-no-owner', 'core-no-runbook', 'core-no-dashboard', 'core-call-loop']))

    useDiagram.getState().setReadinessProfile(false)
    const after = useDiagram.getState().model.enabledRules ?? []
    expect(after).toEqual(['core-call-loop'])
  })

  it('an answer the diagram inherits counts, so the questions follow the resolved values', () => {
    useDiagram.setState({
      model: {
        ...model([
          { ...node('zone1', 'group'), props: { kind: 'zone' }, about: { owner: 'Data team', runbook: 'https://wiki.example.com/zone', dashboard: 'https://grafana.example.com/zone' } },
          { ...node('svc1', 'service'), parent: 'zone1' },
        ]),
        enabledRules: ['core-no-owner', 'core-no-runbook', 'core-no-dashboard'],
      },
    })

    // Nothing fires for the inheriting service; the panel still offers the switch.
    expect(useDiagram.getState().findings).toEqual([])
    expect(renderToStaticMarkup(<PacksPanel />)).toContain('Production readiness')
  })

  it('the questions arrive from the core pack\u2019s optional rules', () => {
    const optional = packRegistry.activeFor([core]).packs.flatMap((pack) => (pack.rules ?? []).filter((rule) => rule.defaultOff === true).map((rule) => rule.id))
    expect(optional).toEqual(expect.arrayContaining(['core-no-owner', 'core-no-runbook', 'core-no-dashboard']))
  })
})
