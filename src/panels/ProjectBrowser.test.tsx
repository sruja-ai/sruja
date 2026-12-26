import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { ProjectBrowser } from './ProjectBrowser.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => {
  const hooks = panelReactHooks(() => panel.slots(), { ref: true })
  return {
    ...(await original<typeof import('react')>()),
    ...hooks,
    useLayoutEffect: hooks.useEffect,
  }
})

const panel = panelTest(() => renderToStaticMarkup(<ProjectBrowser />))
beforeEach(() => panel.reset())
afterEach(() => panel.dispose())

function choose(...files: File[]) {
  panel.draw()
  const input = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'input' && (props as { name: string }).name === 'project-files')
  const { onChange } = input![1] as { onChange: (event: { currentTarget: { files: File[] } }) => void }
  onChange({ currentTarget: { files } })
  return panel.draw()
}

function jsonFile(name: string, value: unknown) {
  return new File([JSON.stringify(value)], name)
}

const overview = () => jsonFile('shop.json', {
  version: 1, documentId: 'shop', edges: [],
  nodes: [
    { id: 'api', name: 'Payments', type: 'service', props: {} },
    { id: 'web', name: 'Storefront', type: 'service', props: {} },
  ],
  projectLinks: [{ diagram: 'root', block: 'api', document: 'payments.json', documentId: 'service', diagramId: 'payments-overview' }],
})

const payments = () => jsonFile('payments.json', {
  version: 2, documentId: 'service',
  diagrams: [{
    id: 'payments-overview', name: 'Payment processing',
    model: { version: 1, nodes: [{ id: 'ledger', name: 'Ledger', type: 'service', props: {} }], edges: [] },
  }],
})

const twoLinks = () => jsonFile('system.json', {
  version: 1, documentId: 'overview', edges: [],
  nodes: [
    { id: 'alpha', name: 'Alpha', type: 'service', props: {} },
    { id: 'beta', name: 'Beta', type: 'service', props: {} },
  ],
  projectLinks: [
    { diagram: 'root', block: 'alpha', document: 'alpha.json', documentId: 'alpha-doc', diagramId: 'root' },
    { diagram: 'root', block: 'beta', document: 'beta.json', documentId: 'beta-doc', diagramId: 'root' },
  ],
})

const child = (fileName: string, documentId: string, id: string, name: string) => jsonFile(fileName, {
  version: 1, documentId, edges: [],
  nodes: [{ id, name, type: 'service', props: {} }],
})

function scrollCanvas(left: number, top: number) {
  const view = canvas()
  view.scrollLeft = left
  view.scrollTop = top
  const region = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'div' && (props as { role?: string }).role === 'region')
  if (!region) throw new Error('Missing project canvas')
  const { onScroll } = region[1] as { onScroll: (event: { currentTarget: { scrollLeft: number; scrollTop: number } }) => void }
  onScroll({ currentTarget: { scrollLeft: left, scrollTop: top } })
}

type FakeCanvas = {
  scrollLeft: number
  scrollTop: number
  scrollTo(left: number, top: number): void
  querySelector(): null
  focus(): void
}

/** Gives the last drawn project canvas a scrollable stand-in, as a mounted browser would. */
function canvas() {
  const region = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'div' && (props as { role?: string }).role === 'region')
  if (!region) throw new Error('Missing project canvas')
  const ref = (region[1] as { ref: { current: FakeCanvas | null } }).ref
  ref.current ??= {
    scrollLeft: 0,
    scrollTop: 0,
    scrollTo(left: number, top: number) { this.scrollLeft = left; this.scrollTop = top },
    querySelector: () => null,
    focus: () => {},
  }
  return ref.current
}

function clickBlock(name: string) {
  const handler = panel.button('Select ' + name).onClick as (event: { currentTarget: { focus: () => void } }) => void
  handler({ currentTarget: { focus: () => {} } })
  return panel.draw()
}

it('offers a starting file and renders an accessible marker without opening the damaged child', async () => {
  const child = new File(['{'], 'payments.json')
  const read = vi.spyOn(child, 'arrayBuffer')
  expect(choose(overview(), child)).toContain('Choose a starting file')
  panel.click('shop.json')
  await vi.waitFor(() => expect(panel.draw()).toContain('shop.json#root'))
  expect(panel.button('Select Payments')).toBeDefined()
  expect(panel.button('Open Payments')).toBeDefined()
  expect(read).not.toHaveBeenCalled()
  expect(panel.click('Back')).toContain('Choose a starting file')
})

it('retries a transient read error and replaces the old project on reselection', async () => {
  const entry = overview()
  vi.spyOn(entry, 'arrayBuffer').mockRejectedValueOnce(new Error('no access'))
  choose(entry)
  await vi.waitFor(() => expect(panel.draw()).toContain('Could not read shop.json'))
  panel.click('Retry')
  await vi.waitFor(() => expect(panel.draw()).toContain('shop.json#root'))
  choose(new File(['{'], 'broken.json'))
  await vi.waitFor(() => expect(panel.draw()).toContain('broken.json'))
  expect(panel.draw()).not.toContain('shop.json')
})

it('retries with the view changes made while a link error stayed on screen', async () => {
  const target = payments()
  const read = vi.spyOn(target, 'arrayBuffer').mockRejectedValueOnce(new Error('no access'))
  choose(overview(), target)
  panel.click('shop.json')
  await vi.waitFor(() => expect(panel.draw()).toContain('shop.json#root'))
  canvas()
  panel.click('Zoom in')
  clickBlock('Payments')
  panel.click('Open Payments')
  await vi.waitFor(() => expect(panel.draw()).toContain('Could not read payments.json'))

  panel.click('Zoom in')
  clickBlock('Storefront')
  scrollCanvas(30, 12)
  panel.click('Retry')
  await vi.waitFor(() => expect(panel.draw()).toContain('payments.json#payments-overview'))
  expect(read).toHaveBeenCalledTimes(2)
  expect(panel.button('Select Ledger')).toBeDefined()
  const back = panel.click('Back')
  expect(back).toContain('150%')
  expect(back).toContain('aria-label="Select Storefront" aria-pressed="true"')
  expect(back).toContain('aria-label="Select Payments" aria-pressed="false"')
  expect(canvas()).toMatchObject({ scrollLeft: 30, scrollTop: 12 })
})

it('keeps view changes made while a linked diagram is still reading', async () => {
  const target = payments()
  const bytes = await target.arrayBuffer()
  let release: (() => void) | undefined
  vi.spyOn(target, 'arrayBuffer').mockImplementation(() => new Promise<ArrayBuffer>(resolve => {
    release = () => resolve(bytes)
  }))
  choose(overview(), target)
  panel.click('shop.json')
  await vi.waitFor(() => expect(panel.draw()).toContain('shop.json#root'))
  canvas()
  panel.click('Open Payments')
  panel.click('Zoom in')
  clickBlock('Storefront')
  scrollCanvas(40, 15)
  expect(release).toBeDefined()
  release!()
  await vi.waitFor(() => expect(panel.draw()).toContain('payments.json#payments-overview'))
  const back = panel.click('Back')
  expect(back).toContain('125%')
  expect(back).toContain('aria-label="Select Storefront" aria-pressed="true"')
  expect(canvas()).toMatchObject({ scrollLeft: 40, scrollTop: 15 })
})

it('ignores a second link open started in the same tick as the first', async () => {
  const alpha = child('alpha.json', 'alpha-doc', 'shared', 'Alpha child')
  const beta = child('beta.json', 'beta-doc', 'shared', 'Beta child')
  const alphaBytes = await alpha.arrayBuffer()
  let release: (() => void) | undefined
  const readAlpha = vi.spyOn(alpha, 'arrayBuffer').mockImplementation(() => new Promise<ArrayBuffer>(resolve => {
    release = () => resolve(alphaBytes)
  }))
  const readBeta = vi.spyOn(beta, 'arrayBuffer')
  choose(twoLinks(), alpha, beta)
  panel.click('system.json')
  await vi.waitFor(() => expect(panel.draw()).toContain('system.json#root'))
  canvas()
  const openAlpha = panel.button('Open Alpha')
  const openBeta = panel.button('Open Beta')
  openAlpha.onClick()
  openBeta.onClick()
  expect(readAlpha).toHaveBeenCalledTimes(1)
  expect(readBeta).not.toHaveBeenCalled()
  expect(release).toBeDefined()
  release!()
  await vi.waitFor(() => expect(panel.draw()).toContain('Select Alpha child'))
  expect(readBeta).not.toHaveBeenCalled()
  expect(panel.draw()).toContain('100%')
})

it('previews only reachable files and clears the download on navigation', async () => {
  choose(overview(), payments(), jsonFile('private.json', {}))
  panel.click('shop.json')
  await vi.waitFor(() => expect(panel.draw()).toContain('shop.json#root'))
  panel.click('Preview offline copy')
  await vi.waitFor(() => expect(panel.draw()).toContain('Download JSON'))
  expect(panel.draw()).toContain('payments.json')
  expect(panel.draw()).not.toContain('private.json')
  panel.click('Back')
  expect(panel.draw()).not.toContain('Download JSON')
})
