import { afterEach, expect, it, vi } from 'vitest'
import { prepareOffline, requestBackgroundSync } from './register.ts'

const scriptURL = 'https://example.org/editor/offline-sw.js'
function browser(registration: object) {
  const serviceWorker = {
    register: vi.fn(async () => registration),
    getRegistration: vi.fn(async () => registration),
  }
  vi.stubGlobal('window', { isSecureContext: true })
  vi.stubGlobal('document', { baseURI: 'https://example.org/editor/index.html?edit=1' })
  vi.stubGlobal('navigator', { serviceWorker })
  return serviceWorker
}
afterEach(() => vi.unstubAllGlobals())

it('requires secure service worker support', async () => {
  vi.stubGlobal('navigator', {})
  await expect(prepareOffline()).rejects.toThrow(/secure connection/)
  const worker = browser({})
  vi.stubGlobal('window', { isSecureContext: false })
  await expect(prepareOffline()).rejects.toThrow(/secure connection/)
  expect(worker.register).not.toHaveBeenCalled()
})

it('waits for activation before reporting background sync support', async () => {
  const installing = Object.assign(new EventTarget(), { state: 'installing' })
  const getTags = vi.fn(async () => [])
  const service = browser({ installing, sync: { getTags } })
  const ready = prepareOffline()
  await Promise.resolve()
  expect(getTags).not.toHaveBeenCalled()
  expect(service.register).toHaveBeenCalledWith(scriptURL, {
    scope: 'https://example.org/editor/', updateViaCache: 'none',
  })
  installing.state = 'activated'
  installing.dispatchEvent(new Event('statechange'))
  await expect(ready).resolves.toBe(true)
  expect(getTags).toHaveBeenCalledOnce()
})

it('reports missing or failed installations', async () => {
  browser({})
  await expect(prepareOffline()).rejects.toThrow(/Could not start/)
  browser({ waiting: Object.assign(new EventTarget(), { state: 'redundant' }) })
  await expect(prepareOffline()).rejects.toThrow(/could not be saved/)
})

it('preserves offline access when scheduling is missing or blocked', async () => {
  browser({ active: { scriptURL } })
  await expect(prepareOffline()).resolves.toBe(false)
  browser({ active: { scriptURL }, sync: { getTags: vi.fn().mockRejectedValue(new Error('disabled')) } })
  await expect(prepareOffline()).resolves.toBe(false)
})

it('schedules only on our active worker and tolerates a registration failure', async () => {
  const sync = { register: vi.fn().mockRejectedValue(new Error('disabled')) }
  browser({ active: { scriptURL: scriptURL + '?other' }, sync })
  await requestBackgroundSync()
  expect(sync.register).not.toHaveBeenCalled()
  browser({ active: { scriptURL }, sync })
  await expect(requestBackgroundSync()).resolves.toBeUndefined()
  expect(sync.register).toHaveBeenCalledWith('sruja-progress')
})
