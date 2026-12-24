import type { ReactNode } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { structuralSnapshot } from '../io/reviewDelta.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node, stored } from '../testing/fixtures.ts'
import { panelTest } from '../testing/panelTest.ts'
import { NeedsAttention } from './NeedsAttention.tsx'

const links = vi.hoisted(() => vi.fn())
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => {
  const { panelReactHooks } = await import('../testing/panelTest.ts')
  return { ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots(), { ref: true }) }
})
vi.mock('../state/diagrams.ts', async (original) => ({
  ...(await original<typeof import('../state/diagrams.ts')>()),
  useDiagramsKept: () => kept,
}))
vi.mock('../io/shareRecords.ts', async (original) => ({
  ...(await original<typeof import('../io/shareRecords.ts')>()), shareOf: links,
}))
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div> }))

const owned = { ...model([node('api', 'service')]), about: { owner: 'Platform' } }
const at = '2026-12-23T00:00:00Z'
const reviewed = { ...owned, checked: { by: 'Asha', at }, reviewBaseline: { at, by: 'Asha', snapshot: structuralSnapshot(owned) } }
const kept = [stored('root', 'Orders', [], { model: reviewed }), stored('other', 'Payments', [node('other-api', 'service')])]
const openDiagram = vi.fn()
const panel = panelTest(() => renderToStaticMarkup(<NeedsAttention />))

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T00:00:00Z'))
  useDiagrams.setState({ ...createDiagramsState(), id: 'root', name: 'Orders', open: openDiagram }, true)
  useDiagram.setState({ ...createInitialState(), model: { ...reviewed, nodes: [{ ...owned.nodes[0]!, name: 'Updated' }] } }, true)
  useUi.setState({ needsAttention: true, attentionFilters: { owner: '', reason: '' }, sharing: false, linkSettings: null, comparing: false, viewOnly: false })
  openDiagram.mockReset().mockResolvedValue(undefined)
  links.mockReset().mockReturnValue(null)
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  panel.reset()
})

afterEach(() => {
  panel.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function choose(id: string, value: string) {
  const select = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'select' && (props as { id: string }).id === id)
  const props = select?.[1] as { onChange: (event: { target: { value: string } }) => void }
  props.onChange({ target: { value } })
  return panel.draw()
}

it('honours both filters, reads the live edit, and keeps the filters while the sheet is closed', () => {
  expect(panel.draw()).toContain('2 systems shown')
  expect(choose('attention-owner', 'Platform')).toContain('1 system shown')
  const filtered = choose('attention-reason', 'changed-review')
  expect(filtered).toContain('1 change since review')
  expect(filtered).not.toContain('Payments')

  useUi.getState().setNeedsAttention(false)
  useUi.getState().setNeedsAttention(true)
  expect(panel.draw()).toContain('1 system shown')
  const empty = choose('attention-reason', 'never-reviewed')
  expect(empty).toContain('0 systems shown')
  expect(empty).toContain('Nothing here needs attention')
})

it('opens the sharing of the diagram a link was made from, and resumes the filtered list after it', async () => {
  links.mockImplementation((id) => id === 'root' ? { id: 'link-id', expiresAt: '2026-12-26', key: 'private-key', word: 'private-word' } : null)
  expect(panel.draw()).not.toMatch(/private-key|private-word/)
  choose('attention-reason', 'expiring-link')
  panel.click('Open sharing')
  await Promise.resolve()
  // The Share sheet stops or updates the link of the open diagram, and asks for no sign-in.
  expect(openDiagram.mock.lastCall?.[0]).toBe('root')
  expect(useUi.getState().sharing).toBe(true)
  expect(panel.draw()).toBe('')
  // Share can hand over to the settings of the diagram's team link, which is still one sheet at a time.
  useUi.setState({ sharing: false, linkSettings: { id: 'team-link', mode: 'team', title: 'Orders', expiresAt: '' } })
  expect(panel.draw()).toBe('')
  useUi.getState().setLinkSettings(null)
  expect(panel.draw()).toContain('1 system shown')
  expect(panel.draw()).not.toContain('Payments')
})

it('gives each owner option its exact name, spaces included', () => {
  const spaced = { ...reviewed, about: { owner: 'Platform  Ops' } }
  useDiagram.setState({ model: { ...spaced, nodes: [{ ...owned.nodes[0]!, name: 'Updated' }] } })
  expect(panel.draw()).toContain('<option value="Platform  Ops">')
  expect(choose('attention-owner', 'Platform  Ops')).toContain('1 system shown')
})

it('opens what can be read in view-only, and offers nothing that edits', async () => {
  useUi.setState({ viewOnly: true })
  const html = panel.draw()
  expect(html).toContain('Never reviewed')
  expect(html).toContain('Open review')
  expect(html).toContain('Show review changes')
  expect(html).not.toContain('Open owner field')
  expect(html).not.toContain('Compare deployed')

  panel.click('Show review changes')
  await Promise.resolve()
  expect(openDiagram).toHaveBeenCalledWith('root', { tab: 'properties', panelOpen: true, pick: null })
  expect(useUi.getState().needsAttention).toBe(false)
})

it('opens the diagram with Properties ready for its review changes', async () => {
  panel.draw()
  panel.click('Show review changes')
  await Promise.resolve()
  expect(openDiagram).toHaveBeenCalledWith('root', { tab: 'properties', panelOpen: true, pick: null })
  expect(useUi.getState().needsAttention).toBe(false)
})
