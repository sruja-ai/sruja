import { beforeEach, expect, it } from 'vitest'
import { createRegistry } from '../packs/registry.ts'
import type { PackManifest } from '../packs/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { retryPacks, tellPackLeftOut } from './packRetry.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

const privacy: PackManifest = { id: 'privacy', name: 'Privacy', version: '1.0.0', description: 'Asks about personal data.' }

beforeEach(() => {
  useUi.setState({ toasts: [] })
  useDiagram.setState(createInitialState(), true)
})

it('offers the retry until it works, then takes the message away and leaves the diagram and its steps back alone', async () => {
  let isThere = false
  const registry = createRegistry([{ folder: 'privacy', load: () => (isThere ? Promise.resolve(privacy) : Promise.reject(new Error('offline'))) }])
  await registry.whenLoaded()
  const drawn = { ...model([node('svc1', 'service')]), packs: [{ id: 'privacy' }] }
  useDiagram.getState().assume(drawn)
  const { history } = useDiagram.getState()
  tellPackLeftOut(registry.activeFor(drawn.packs).leftOut[0]!)
  expect(useUi.getState().toasts[0]).toMatchObject({ stays: true, action: { label: 'Try again' } })

  expect(await retryPacks(registry)).toBe(false)
  expect(useUi.getState().toasts.map((toast) => toast.action?.label)).toEqual(['Try again', 'Try again'])

  isThere = true
  expect(await retryPacks(registry)).toBe(true)
  expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual(['The packs are loaded.'])
  expect(useDiagram.getState().model).toBe(drawn)
  expect(useDiagram.getState().history).toBe(history)
})
