import { afterEach, describe, expect, it, vi } from 'vitest'
import { exposeStoresInDevelopment } from './devHandle.ts'

type Handle = { sruja?: unknown }

afterEach(() => {
  delete (globalThis as Handle).sruja
  vi.unstubAllEnvs()
})

describe('exposeStoresInDevelopment', () => {
  it('puts the stores where a browser console can reach them while developing', () => {
    vi.stubEnv('DEV', true)
    exposeStoresInDevelopment()
    expect(Object.keys((globalThis as Handle).sruja as object).sort()).toEqual(['diagram', 'diagrams', 'overlaps', 'ui'])
  })

  it('leaves a production build alone', () => {
    vi.stubEnv('DEV', false)
    exposeStoresInDevelopment()
    expect((globalThis as Handle).sruja).toBeUndefined()
  })
})
