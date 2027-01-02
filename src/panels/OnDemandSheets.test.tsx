import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { useUi } from '../state/ui.ts'
import { ON_DEMAND_SHEETS } from './onDemandSheets.ts'
import { OnDemandSheets } from './OnDemandSheets.tsx'

const load = vi.hoisted(() => vi.fn())
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))
// The real one moves the focus, which scripts/smoke-sheet-loading.mjs checks in a browser.
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
vi.mock('./onDemandSheets.ts', async (original) => {
  const real = await original<typeof import('./onDemandSheets.ts')>()
  return { ...real, ON_DEMAND_SHEETS: [{ ...real.ON_DEMAND_SHEETS[0]!, load }], ALL: real.ON_DEMAND_SHEETS }
})

const panel = panelTest(() => renderToStaticMarkup(<OnDemandSheets />))
const settled = () => new Promise((done) => setTimeout(done, 0))

beforeEach(() => {
  vi.stubGlobal('requestIdleCallback', vi.fn(() => 1))
  vi.stubGlobal('cancelIdleCallback', vi.fn())
  load.mockReset()
  panel.reset()
  // Every sheet starts closed, including the team sheets, which "closes the sheet it opens" opens in every build.
  useUi.setState({ customBlocks: false, toasts: [], discussion: false, versionReview: false })
})
afterEach(() => vi.unstubAllGlobals())

describe('a sheet that is not in the first load', () => {
  it('is fetched when it is opened, then drawn', async () => {
    load.mockResolvedValue(() => <p>The sheet</p>)
    expect(panel.draw()).toBe('')
    expect(load).not.toHaveBeenCalled()

    useUi.setState({ customBlocks: true })
    const waiting = panel.draw()
    expect(waiting).toContain('aria-label="Custom blocks"')
    expect(waiting).toContain('Loading…')
    await settled()
    expect(panel.draw()).toBe('<p>The sheet</p>')
  })

  it('is fetched ahead of time once the page is idle, and says nothing when that does not work', async () => {
    load.mockRejectedValue(new Error('offline'))
    panel.draw()
    vi.mocked(requestIdleCallback).mock.calls[0]![0]({ didTimeout: false, timeRemaining: () => 1 })
    await settled()
    expect(load).toHaveBeenCalledTimes(1)
    expect(useUi.getState().toasts).toEqual([])
  })

  it('closes and says what to do when it cannot be fetched, and tries again the next time', async () => {
    load.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(() => <p>The sheet</p>)
    useUi.setState({ customBlocks: true })
    panel.draw()
    await settled()
    expect(useUi.getState().customBlocks).toBe(false)
    expect(useUi.getState().toasts.map((toast) => toast.message).join()).toContain('"Custom blocks" could not be loaded.')

    panel.draw()
    useUi.setState({ customBlocks: true })
    panel.draw()
    await settled()
    expect(panel.draw()).toContain('The sheet')
  })
})

it('closes the sheet it opens, for every sheet', async () => {
  const { ALL } = (await import('./onDemandSheets.ts')) as unknown as { ALL: typeof ON_DEMAND_SHEETS }
  // Team discussion and Version review are sheets only in a build with their switch on (onDemandSheets.ts).
  useUi.setState({ customBlocks: true, exporting: true, sharing: true, checking: true, describing: true, importing: true, backstage: true, dossier: true, needsAttention: true, impact: { diagramId: 'd', blockId: 'b' }, linkImpact: { url: 'https://tracker.example.com/1', name: 'PAY-1' }, linkingSystem: 'b', timeline: true, comparing: true, sequencing: true, discussion: true, versionReview: true, inbox: true })
  for (const sheet of ALL) {
    if (sheet.name === 'Illustrate') useUi.getState().setExporting(true, {})
    if (sheet.name === 'Export') useUi.getState().setExporting(true)
    expect(sheet.isOpen(useUi.getState()), sheet.name).toBe(true)
    sheet.close(useUi.getState())
    expect(sheet.isOpen(useUi.getState()), sheet.name).toBe(false)
    expect(await sheet.load(), sheet.name).toBeTypeOf('function')
  }
})

it('registers Needs attention as a sheet that can be opened and dismissed', async () => {
  const { ALL } = (await import('./onDemandSheets.ts')) as unknown as { ALL: typeof ON_DEMAND_SHEETS }
  const sheet = ALL.find(({ name }) => name === 'Needs attention')
  expect(sheet).toBeDefined()
  useUi.getState().setNeedsAttention(true)
  expect(sheet?.isOpen(useUi.getState())).toBe(true)
  expect(await sheet?.load()).toBeTypeOf('function')
  sheet?.close(useUi.getState())
  expect(sheet?.isOpen(useUi.getState())).toBe(false)
})

it('dismisses only the active Share dialog while its code loads', async () => {
  const { ALL } = (await import('./onDemandSheets.ts')) as unknown as { ALL: typeof ON_DEMAND_SHEETS }
  const share = ALL.find(({ name }) => name === 'Share')!
  useUi.setState({ sharing: false, publishing: true, linkSettings: { id: 'x', mode: 'team', title: 'Orders', expiresAt: '' } })
  expect(share.isOpen(useUi.getState())).toBe(true)
  share.close(useUi.getState())
  expect(useUi.getState().linkSettings).toBeNull()
  expect(share.isOpen(useUi.getState())).toBe(true)
  share.close(useUi.getState())
  expect(share.isOpen(useUi.getState())).toBe(false)
})

it('only preloads Custom blocks, Export and Import before interaction', async () => {
  const { ALL } = (await import('./onDemandSheets.ts')) as unknown as { ALL: typeof ON_DEMAND_SHEETS }
  expect(ALL.filter(sheet => sheet.preload).map(sheet => sheet.name)).toEqual([
    'Custom blocks', 'Export', 'Import existing system',
  ])
})
