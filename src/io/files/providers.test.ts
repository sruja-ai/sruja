import { afterEach, describe, expect, it } from 'vitest'
import { availableProviders, providerOf, useProviders } from './providers.ts'
import type { FileProvider, ProviderId } from './types.ts'

function fakeProvider(id: ProviderId, label: string, isAvailable: boolean): FileProvider {
  return {
    id,
    label,
    available: () => isAvailable,
    open: async () => ({ ok: false, problem: 'cancelled' }),
    save: async () => ({ ok: false, problem: 'cancelled' }),
    saveAs: async () => ({ ok: false, problem: 'cancelled' }),
  }
}

afterEach(() => {
  useProviders(null)
})

describe('the list of file providers', () => {
  it('returns only available providers from availableProviders while providerOf finds all registered ones', () => {
    const fakeA = fakeProvider('local', 'this computer', true)
    const fakeB = fakeProvider('drive', 'Google Drive', false)
    useProviders([fakeA, fakeB])

    expect(availableProviders()).toEqual([fakeA])
    expect(providerOf('local')).toBe(fakeA)
    expect(providerOf('drive')).toBe(fakeB)
  })

  it('orders available providers as local then drive', () => {
    const drive = fakeProvider('drive', 'Google Drive', true)
    const local = fakeProvider('local', 'this computer', true)
    useProviders([drive, local])

    expect(availableProviders()).toEqual([local, drive])
  })

  it('restores the default providers when useProviders(null) is called', () => {
    const fake = fakeProvider('drive', 'Google Drive', true)
    useProviders([fake])
    expect(providerOf('drive')).toBe(fake)

    useProviders(null)
    expect(providerOf('drive')).not.toBe(fake)
  })
})
