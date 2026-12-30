import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadSaved, saveSaved, type StorageLike } from '../io/storage.ts'
import type { Flow, Step } from '../model/types.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, diagramsKept, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { goToStep, present, presentFlow, presentFromLink, stageOf, stageWhileAway, stepPresentation, stopPresenting } from './playback.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

const process = (id: string, caption: string, fields: Partial<Step> = {}): Step => ({ id, type: 'process', caption, ...fields })
const orders: Flow = {
  id: 'orders', name: 'Order checkout',
  steps: [
    process('home', 'Start checkout'),
    process('charge', 'Charge the card', { diagram: 'payment', nodes: ['gateway'], actor: 'Checkout' }),
    process('receipt', 'Send the receipt', { diagram: 'receipt', nodes: ['mailer'] }),
  ],
}
const refunds: Flow = { id: 'refunds', name: 'Refund', steps: [process('refund', 'Send the refund')] }
const homeModel = {
  ...model([
    { ...node('pay', 'service'), opens: 'payment' },
    { ...node('send', 'service'), opens: 'receipt' },
  ]),
  flows: [orders, refunds],
}

let storage: StorageLike
const now = () => useDiagrams.getState()
const talk = () => useUi.getState().presenting

beforeEach(async () => {
  const entries = new Map<string, string>()
  storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useUi.setState(useUi.getInitialState(), true)
  const diagrams = [
    stored('home', 'Shop', [], { systemId: 'shop', model: homeModel }),
    stored('payment', 'Payment', [node('gateway', 'service')], { systemId: 'shop', parent: { diagramId: 'home', blockId: 'pay' } }),
    stored('receipt', 'Receipt', [node('mailer', 'service')], { systemId: 'shop', parent: { diagramId: 'home', blockId: 'send' } }),
  ]
  saveSaved(savedWith(diagrams, { systems: { shop: systemRecord('shop', 'Shop', 'home') } }), storage)
  await now().open('home', { history: 'none' })
})

afterEach(() => vi.unstubAllGlobals())

function visibleStage() {
  const current = useDiagram.getState().model
  const kept = new Map(diagramsKept().map(({ id, model }) => [id, model]))
  kept.set(now().id, current)
  return stageOf(current, useUi.getState(), new Set(kept.keys()), { openId: now().id, diagrams: kept })
}

it('jumps straight to a child step and follows the breadcrumb to a sibling before restoring the editor', async () => {
  useUi.setState({ flowId: orders.id, stepId: 'receipt' })
  present(orders.id)

  await goToStep(1)
  expect(now().id).toBe('payment')
  expect(visibleStage()?.frame).toMatchObject({ caption: 'Charge the card', actor: 'Checkout', lit: new Set(['gateway']) })

  await goToStep(2)
  expect(now().id).toBe('receipt')
  expect(now().trail.map((place) => place.diagram)).toEqual(['home'])
  expect(visibleStage()?.frame).toMatchObject({ caption: 'Send the receipt', lit: new Set(['mailer']) })
  await stepPresentation('last')
  expect(now().id).toBe('home')
  expect(visibleStage()?.frame).toMatchObject({ whole: true, caption: '' })
  await stopPresenting()
  expect(useUi.getState()).toMatchObject({ presenting: null, flowId: orders.id, stepId: 'receipt' })
})

it('keeps the caption when an intended destination was deleted and continues to the next kept diagram', async () => {
  const saved = loadSaved(storage).saved!
  saveSaved({ ...saved, diagrams: saved.diagrams.filter((diagram) => diagram.id !== 'payment') }, storage)
  present(orders.id)

  await goToStep(1)
  expect(now().id).toBe('home')
  expect(visibleStage()?.frame).toMatchObject({
    caption: 'Charge the card', actor: 'Checkout', whole: true,
    lit: new Set(), down: new Set(), travelling: [],
  })
  await stepPresentation('next')
  expect(now().id).toBe('receipt')
  expect(visibleStage()?.frame.caption).toBe('Send the receipt')
  await stopPresenting()
})

it('continues with a different scenario and restores the original editor selection after leaving fullscreen', async () => {
  useUi.setState({ flowId: orders.id, stepId: 'home' })
  const requestFullscreen = vi.fn().mockRejectedValue(new Error('Denied'))
  const exitFullscreen = vi.fn().mockRejectedValue(new Error('Already closed'))
  const surface = { requestFullscreen }
  const page = { documentElement: surface, fullscreenElement: null as typeof surface | null, exitFullscreen }
  vi.stubGlobal('document', page)
  present(orders.id)
  expect(requestFullscreen).toHaveBeenCalledOnce()
  await stepPresentation('next')
  await stepPresentation('first')
  await presentFlow(refunds.id)
  expect(visibleStage()?.frame.caption).toBe('Send the refund')
  page.fullscreenElement = surface
  await stopPresenting()
  expect(exitFullscreen).toHaveBeenCalledOnce()
  expect(useUi.getState()).toMatchObject({ presenting: null, flowId: orders.id, stepId: 'home' })
})

it('keeps a caption-only presentation usable while visiting a diagram that has no staged marks', async () => {
  present(orders.id)
  await goToStep(1)
  const running = talk()!
  const scope = { openId: 'payment', diagrams: new Map([['payment', useDiagram.getState().model]]) }

  expect(stageOf(useDiagram.getState().model, useUi.getState(), new Set(['payment']), scope)).toBeNull()
  expect(stageWhileAway(running)?.frame).toMatchObject({
    caption: 'Charge the card', whole: true, lit: new Set(), travelling: [],
  })
  await stopPresenting()
  expect(now().id).toBe('home')
})

it('keeps the fallback captions for simultaneous work and clears them when a talk passes its end', async () => {
  const withAudit = {
    ...orders,
    steps: [{
      ...orders.steps[1]!,
      parallel: [process('audit', 'Write audit', { diagram: 'payment' })],
    }],
  }
  useDiagram.setState({ model: { ...homeModel, flows: [withAudit] } })
  present(orders.id)
  await goToStep(0)

  const away = talk()!
  expect(stageWhileAway(away)?.frame.caption).toBe('Charge the card\nWrite audit')
  expect(stageWhileAway({ ...away, index: 10 })?.frame).toMatchObject({ whole: true, caption: '' })
  await stopPresenting()
})

it('does not resume a stale navigation after the presenter stops and starts another scenario', async () => {
  present(orders.id)
  const moving = goToStep(1)
  const stopping = stopPresenting()
  await stopping
  present(refunds.id)
  await moving

  expect(now().id).toBe('home')
  expect(visibleStage()?.frame.caption).toBe('Send the refund')
  await stopPresenting()
})

it('recovers from a cancelled direct child open by resolving the named diagram', async () => {
  present(orders.id)
  const cancelled = vi.spyOn(now(), 'openFrom').mockResolvedValueOnce(false)
  try {
    await goToStep(1)
    expect(now().id).toBe('payment')
    expect(visibleStage()?.frame.caption).toBe('Charge the card')
    await stopPresenting()
  } finally {
    cancelled.mockRestore()
  }
})

it('stays on the current diagram when the scenario is removed and explains why an empty talk cannot start', async () => {
  present(orders.id)
  useDiagram.setState({ model: { ...homeModel, flows: [refunds] } })
  expect(visibleStage()).toBeNull()
  await stepPresentation('next')
  expect(now().id).toBe('home')
  expect(visibleStage()).toBeNull()
  await stopPresenting()

  // A link requesting a talk in an empty scenario shows the diagram and gives a reason.
  useDiagram.setState({ model: { ...homeModel, flows: [{ ...refunds, steps: [] }] } })
  presentFromLink()
  expect(talk()).toBeNull()
  expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('This diagram has no flow to play, so it is shown as it is.')
})
