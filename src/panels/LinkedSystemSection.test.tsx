import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LinkedSystemMark } from '../canvas/nodes/LinkedSystemMark.tsx'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { linkedSystemOf } from '../model/linkedSystems.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { useLinkedSystemNames } from '../state/linkedSystemNames.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { BEN, listedSystems } from '../testing/listedSystems.ts'
import { panelTest } from '../testing/panelTest.ts'
import { LinkSystemSheet } from './LinkSystemSheet.tsx'
import { LinkedSystemSection } from './LinkedSystemSection.tsx'

const LINK = 'link000000000001'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { callback: true, ref: true }),
  useLayoutEffect: (await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots()).useEffect,
}))
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ title, children }: { title: string; children: React.ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))

const block = (id = 'svc1') => useDiagram.getState().model.nodes.find((one) => one.id === id)!
const linkOf = () => linkedSystemOf(useDiagram.getState().model, 'svc1')
let shown: () => React.ReactNode
const panel = panelTest(() => renderToStaticMarkup(shown()))
const settled = async () => {
  await new Promise<void>((resolve) => setTimeout(resolve, 5))
  return panel.draw()
}
const show = (part: () => React.ReactNode) => {
  panel.reset()
  shown = part
  return panel.draw()
}

let team: ReturnType<typeof listedSystems>
beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', () => 1)
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: model([node('svc1', 'service'), node('grp1', 'group')]) })
  useUi.setState({ linkingSystem: null, toasts: [], presenting: null })
  team = listedSystems()
  team.signIn(null)
  await useLinkedSystemNames.getState().lookUp()
  useDirectorySearch.getState().keepFor(null)
  team.signIn(BEN)
  await team.list({ id: LINK, title: 'Checkout', owner: 'Payments' })
})
afterEach(() => {
  panel.dispose()
  team.dispose()
  vi.unstubAllGlobals()
})

it('links a block to a system picked from the directory, then removes the link', async () => {
  show(() => <LinkedSystemSection node={block()} />)
  panel.click(/Link to a published system/)
  expect(useUi.getState().linkingSystem).toBe('svc1')

  show(() => <LinkSystemSheet />)
  panel.draw()
  expect(await settled()).toContain('Choose the system “svc1” stands for.')
  panel.click('Link to Checkout, Payments')
  expect(linkOf()).toBe(LINK)
  expect(block().name).toBe('svc1')
  expect(useUi.getState().linkingSystem).toBeNull()

  // The name is there at once, without asking the directory for it again.
  const html = show(() => <LinkedSystemSection node={block()} />)
  expect(html).toMatch(/Checkout<span[^>]*>Payments/)
  expect(html).toContain('Declared dependency · Version 1')
  expect(html).toContain('Open system')
  panel.click('Remove link')
  expect(linkOf()).toBeUndefined()
})

it('offers a group nothing, and a block nothing where the app has no sign-in, but still shows and removes a link there', () => {
  expect(show(() => <LinkedSystemSection node={block('grp1')} />)).toBe('')
  firebaseAuthIs({ ...firebaseAuth(), available: false })
  expect(show(() => <LinkedSystemSection node={block()} />)).toBe('')
  useDiagram.getState().setLinkedSystem('svc1', LINK)
  const html = show(() => <LinkedSystemSection node={block()} />)
  expect(html).toContain('This copy of the app has no sign-in')
  expect(html).not.toMatch(/Open system|Change/)
  panel.click('Remove link')
  expect(linkOf()).toBeUndefined()
})

it('names the team on the block only for someone who may see it, and does not open it during a talk', async () => {
  useDiagram.getState().setLinkedSystem('svc1', LINK)
  const mark = () => <LinkedSystemMark id="svc1" link={LINK} />
  show(mark)
  expect(await settled()).toContain('Stands for “Checkout”, a published system of Payments. Open it.')
  team.signIn(null)
  const html = panel.draw()
  expect(html).toContain('Another team')
  expect(html).not.toMatch(/Checkout|Payments/)
  useUi.setState({ presenting: {} as never })
  expect(panel.draw()).not.toContain('<button')
})

it('can link directly to a matching service inside the publication without recording names', async () => {
  useUi.getState().setLinkingSystem('svc1')
  show(() => <LinkSystemSheet />)
  panel.draw()
  await settled()
  await useDirectorySearch.getState().search({ words: 'Ledger', team: '' })
  expect(panel.draw()).toContain('Link to Ledger')
  panel.click(/Link to Ledger/)
  expect(useDiagram.getState().model.linkedSystems).toEqual([{ block: 'svc1', link: LINK, target: { diagram: 'in', block: 'b0' } }])
})
