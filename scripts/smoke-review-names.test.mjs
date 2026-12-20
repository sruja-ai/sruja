import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { parseSaved } from '../src/io/storage.ts'
import { BlockForm } from '../src/panels/BlockForm.tsx'
import { BackToReview } from '../src/panels/ReviewNavigation.tsx'
import { openFindingProperties } from '../src/panels/reviewFocus.ts'
import { useDiagram } from '../src/state/store.ts'
import { useUi } from '../src/state/ui.ts'
import { coreFindings } from '../src/testing/fixtures.ts'
import { similarNames } from './smoke-review-names.mjs'

vi.mock('zustand', async original => (await import('../src/testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async original => ({ ...await original(), useReactFlow: () => ({}) }))

afterEach(() => {
  vi.unstubAllGlobals()
  useDiagram.setState(useDiagram.getInitialState(), true)
  useUi.setState(useUi.getInitialState(), true)
})

it('keeps both names distinct from saved diagram through single-instance review and editing', async () => {
  const { saved } = parseSaved(JSON.stringify(similarNames()))
  const { model } = saved.diagrams.find(diagram => diagram.id === saved.open)
  const findings = coreFindings(model).filter(finding => finding.ruleId === 'core-single-instance-service')
  expect(findings.map(finding => finding.targetId).sort()).toEqual(['p1', 'p2'])
  await useDiagram.getState().open(model)
  const pending = new Set(findings.map(finding => finding.targetId))
  const frames = []
  vi.stubGlobal('requestAnimationFrame', callback => frames.push(callback))
  const field = { focus: vi.fn() }
  const group = { querySelector: () => field, scrollIntoView: vi.fn() }
  const panel = { getAttribute: () => 'tab-properties', querySelector: () => group }
  const first = { focus: vi.fn() }
  const reviewTab = { focus: vi.fn() }
  vi.stubGlobal('document', {
    getElementById: id => ({ 'inspector-panel': panel, 'tab-review': reviewTab })[id],
    querySelector: () => pending.size ? first : null,
  })
  for (const finding of findings) {
    const id = finding.targetId
    const name = model.nodes.find(node => node.id === id).name
    expect(name.endsWith(id === 'p1' ? 'WEST' : 'EAST')).toBe(true)
    useUi.getState().select({ nodes: [id], edges: [] })
    const form = () => renderToStaticMarkup(createElement(BlockForm, { id }))
    expect(form()).not.toContain('review-block-name')
    openFindingProperties(finding, true)
    const html = form()
    expect(html.match(/data-review-field=/g)).toHaveLength(1)
    expect(html).toContain(`<strong class="review-block-name">${name}</strong>`)
    expect(html).toMatch(/review-block-name.*Instances.*Back to review/s)
    frames.shift()()
    expect(field.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(group.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    useDiagram.getState().updateBlock(id, { props: { instances: 2 } })
    const remaining = coreFindings(useDiagram.getState().model)
    pending.delete(id)
    expect(remaining.filter(item => item.ruleId === finding.ruleId).map(item => item.targetId)).toEqual([...pending])
    BackToReview().props.onClick()
    expect(useUi.getState()).toMatchObject({ tab: 'review', reviewField: undefined })
    frames.shift()()
    expect(first.focus).toHaveBeenCalledTimes(pending.size ? 1 : 0)
    expect(reviewTab.focus).toHaveBeenCalledTimes(pending.size ? 0 : 1)
    vi.clearAllMocks()
  }
})

it('falls back to the Properties tab when the field is unavailable and leaves a changed panel alone', () => {
  const frames = []
  vi.stubGlobal('requestAnimationFrame', callback => frames.push(callback))
  const tab = { focus: vi.fn() }
  const panel = { getAttribute: () => 'tab-properties', querySelector: () => null, scrollTop: 120 }
  vi.stubGlobal('document', {
    getElementById: id => ({ 'inspector-panel': panel, 'tab-properties': tab })[id],
  })
  const finding = { ruleId: 'core-single-instance-service' }
  openFindingProperties(finding, true)
  frames.shift()()
  expect(tab.focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(panel.scrollTop).toBe(0)

  openFindingProperties(finding, true)
  panel.getAttribute = () => 'tab-review'
  panel.scrollTop = 200
  frames.shift()()
  expect(tab.focus).toHaveBeenCalledOnce()
  expect(panel.scrollTop).toBe(200)
})
