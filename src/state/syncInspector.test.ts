import { beforeEach, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import { useDiagram } from './store.ts'
import { syncInspector } from './syncInspector.ts'
import { useUi } from './ui.ts'

beforeEach(() => {
  useDiagram.setState({ model: model() })
  useUi.setState({
    panelOpen: true, panelsChosen: { panel: false, palette: false }, previewLock: false,
    tab: 'properties', reviewMarks: false, selected: { nodes: [], edges: [] },
  })
})

it('closes automatic settings on a blank desktop before they can request packs', () => {
  syncInspector(false, false)
  expect(useUi.getState().panelOpen).toBe(false)
  useUi.getState().togglePanel()
  syncInspector(false, false)
  expect(useUi.getState().panelOpen).toBe(true)
})

it('follows a selection on desktop and keeps touch properties open over the canvas', () => {
  useDiagram.setState({ model: model([node('api', 'service')]) })
  syncInspector(false, false)
  expect(useUi.getState().panelOpen).toBe(false)
  useUi.getState().select({ nodes: ['api'] })
  syncInspector(false, false)
  expect(useUi.getState().panelOpen).toBe(true)
  syncInspector(true, false)
  expect(useUi.getState().panelOpen).toBe(true)
  useUi.getState().select({})
  syncInspector(true, false)
  expect(useUi.getState().panelOpen).toBe(false)
})

it('keeps deployment reviews and previews in their requested layout', () => {
  useUi.setState({ tab: 'review' })
  syncInspector(true, true)
  expect(useUi.getState().panelOpen).toBe(true)
  useUi.setState({ previewLock: true })
  syncInspector(false, false)
  expect(useUi.getState().panelOpen).toBe(true)
})

it('opens a challenge or marked drawing only where there is room', () => {
  useDiagram.setState({ model: { ...model(), challenge: 'one-of-everything' } })
  syncInspector(true, false)
  expect(useUi.getState().panelOpen).toBe(false)
  syncInspector(false, false)
  expect(useUi.getState().panelOpen).toBe(true)
  useDiagram.setState({ model: model([node('api', 'service')]) })
  useUi.setState({ panelOpen: false, reviewMarks: true })
  syncInspector(false, false)
  expect(useUi.getState().panelOpen).toBe(true)
})
