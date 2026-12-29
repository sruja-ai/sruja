import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredDiagram } from '../io/storage.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { jumpTo } from './overviewJump.ts'

function makeDiagram(): StoredDiagram {
  return {
    id: 'orders',
    name: 'Orders system example',
    systemId: 'sys-orders',
    savedAt: 0,
    parent: null,
    viewport: { x: 0, y: 0, zoom: 1 },
    model: {
      version: 1,
      nodes: [
        { id: 'svc2', type: 'service', name: 'Notification service', props: {} },
        { id: 'ext1', type: 'externalSystem', name: 'Email provider', props: {} },
      ],
      edges: [{ id: 'e6', from: 'svc2', to: 'ext1', props: {} }],
      layout: {
        svc2: { x: 0, y: 0, w: 200, h: 64 },
        ext1: { x: 240, y: 0, w: 200, h: 64 },
      },
      packs: [{ id: 'core', version: '1' }],
      comments: [],
      dismissed: [],
      flows: [],
    },
  }
}

function stubMedia(matches: boolean) {
  vi.stubGlobal('window', {
    matchMedia: () => ({
      matches,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  })
}

describe('jumpTo from Overview Questions', () => {
  const members = [makeDiagram()]

  beforeEach(() => {
    vi.spyOn(useDiagrams.getState(), 'open').mockImplementation(async (id: string) => {
      useDiagrams.setState({ id })
    })
    useDiagrams.setState({ id: 'orders' })
    useUi.setState({
      panelOpen: false,
      panelsChosen: { palette: false, panel: false },
      tab: 'properties',
      selected: { nodes: [], edges: [] },
      reviewSelection: null,
      reviewOpen: [],
      reviewFocus: null,
      stepId: 'step-1',
      layerFocus: 'layer-1',
      presenting: null,
      recording: false,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('on a compact phone window, a pointer tap closes the drawer, highlights the target, and records the question', async () => {
    stubMedia(true)

    await jumpTo('orders', 'e6', 'q-timeout', members, true)

    expect(useUi.getState()).toMatchObject({
      panelOpen: false,
      panelsChosen: { palette: false, panel: false },
      tab: 'review',
      selected: { nodes: [], edges: ['e6'] },
      reviewSelection: { nodes: [], edges: ['e6'] },
      reviewOpen: ['q-timeout'],
      reviewFocus: { target: 'e6', keys: ['q-timeout'], byKeys: false },
      stepId: null,
      layerFocus: null,
    })
  })

  it('on a compact phone window, keyboard activation keeps the drawer open and requests card focus', async () => {
    stubMedia(true)

    await jumpTo('orders', 'e6', 'q-timeout', members, false)

    expect(useUi.getState()).toMatchObject({
      panelOpen: true,
      tab: 'review',
      selected: { nodes: [], edges: ['e6'] },
      reviewOpen: ['q-timeout'],
      reviewFocus: { target: 'e6', keys: ['q-timeout'], byKeys: true },
    })
  })

  it('on desktop, keeps the Review panel open with existing behavior intact', async () => {
    stubMedia(false)

    await jumpTo('orders', 'e6', 'q-timeout', members, true)

    expect(useUi.getState()).toMatchObject({
      panelOpen: true,
      panelsChosen: { palette: false, panel: true },
      tab: 'review',
      selected: { nodes: [], edges: ['e6'] },
      reviewSelection: null,
      reviewOpen: ['q-timeout'],
      reviewFocus: { target: 'e6', keys: ['q-timeout'], byKeys: false },
    })
  })
})
