import { describe, expect, it, vi } from 'vitest'
import { MAX_RESOURCE_FILE_BYTES } from '../resources/resourceFile.ts'
import { localFileProvider } from './localFile.ts'
import type { FileHandle, Pickers } from './localFile.ts'

function fakeHandle(name: string, initialText: string, initialModified = 1000) {
  let content = initialText
  let modified = initialModified

  const handle: FileHandle = {
    name,
    async getFile() {
      return new File([content], name, { type: 'application/json', lastModified: modified })
    },
    async createWritable() {
      let pending = ''
      return {
        async write(text: string) {
          pending = text
        },
        async close() {
          content = pending
          modified += 100
        },
      }
    },
  }

  return {
    handle,
    text: () => content,
    setModified: (value: number) => {
      modified = value
    },
  }
}

describe('the local file provider', () => {
  it('opens a file and returns its text and ref', async () => {
    const fake = fakeHandle('orders.json', '{"nodes":[]}', 1700000000000)
    const provider = localFileProvider({
      showOpenFilePicker: async () => [fake.handle],
      showSaveFilePicker: async () => fake.handle,
    })

    expect(provider.id).toBe('local')
    expect(provider.label).toBe('this computer')
    expect(provider.available()).toBe(true)

    const opened = await provider.open()
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    expect(opened.text).toBe('{"nodes":[]}')
    expect(opened.ref.provider).toBe('local')
    expect(opened.ref.name).toBe('orders.json')
    expect(opened.ref.version).toBe('1700000000000')
  })

  it('saves back to an opened file and updates lastModified', async () => {
    const fake = fakeHandle('orders.json', '{"nodes":[]}', 1000)
    const provider = localFileProvider({
      showOpenFilePicker: async () => [fake.handle],
      showSaveFilePicker: async () => fake.handle,
    })

    const opened = await provider.open()
    expect(opened.ok).toBe(true)
    if (!opened.ok) return

    const saved = await provider.save(opened.ref, '{"nodes":[1]}')
    expect(saved.ok).toBe(true)
    if (!saved.ok) return
    expect(fake.text()).toBe('{"nodes":[1]}')
    expect(saved.ref.version).toBe('1100')
    expect(saved.ref.id).toBe(opened.ref.id)
  })

  it('reports a conflict when lastModified moved, and writes when force is true', async () => {
    const fake = fakeHandle('orders.json', '{"nodes":[]}', 1000)
    const provider = localFileProvider({
      showOpenFilePicker: async () => [fake.handle],
      showSaveFilePicker: async () => fake.handle,
    })

    const opened = await provider.open()
    expect(opened.ok).toBe(true)
    if (!opened.ok) return

    fake.setModified(2500)

    const blocked = await provider.save(opened.ref, '{"nodes":[1]}')
    expect(blocked).toEqual({ ok: false, problem: 'conflict' })
    expect(fake.text()).toBe('{"nodes":[]}')

    const forced = await provider.save(opened.ref, '{"nodes":[1]}', true)
    expect(forced.ok).toBe(true)
    if (!forced.ok) return
    expect(fake.text()).toBe('{"nodes":[1]}')
    expect(forced.ref.version).toBe('2600')
  })

  it('returns gone when saving a ref whose handle is not in memory', async () => {
    const provider = localFileProvider({
      showOpenFilePicker: async () => [],
      showSaveFilePicker: async () => fakeHandle('a.json', '').handle,
    })

    const stale = { provider: 'local' as const, id: 'missing-after-reload', name: 'orders.json', version: '1000' }
    expect(provider.holds?.(stale)).toBe(false)
    const result = await provider.save(stale, '{}')
    expect(result).toEqual({ ok: false, problem: 'gone' })
  })

  it('saves as a new file with a .json suggested name and keeps the handle', async () => {
    const fake = fakeHandle('billing.json', '', 5000)
    let receivedOptions: object | undefined
    const provider = localFileProvider({
      showOpenFilePicker: async () => [fake.handle],
      showSaveFilePicker: async (options) => {
        receivedOptions = options
        return fake.handle
      },
    })

    const written = await provider.saveAs('billing', '{"version":1}')
    expect(written.ok).toBe(true)
    if (!written.ok) return
    expect((receivedOptions as { suggestedName?: string }).suggestedName).toBe('billing.json')
    expect(fake.text()).toBe('{"version":1}')
    expect(written.ref.name).toBe('billing.json')

    const again = await provider.save(written.ref, '{"version":2}')
    expect(again.ok).toBe(true)
    expect(fake.text()).toBe('{"version":2}')
  })

  it('returns large without reading when the chosen file is over 5 MiB', async () => {
    const big = new File([new Uint8Array(MAX_RESOURCE_FILE_BYTES + 1)], 'big.json', { type: 'application/json' })
    const read = vi.spyOn(big, 'text')
    const handle: FileHandle = {
      name: 'big.json',
      getFile: async () => big,
      createWritable: async () => {
        throw new Error('not used')
      },
    }
    const provider = localFileProvider({
      showOpenFilePicker: async () => [handle],
      showSaveFilePicker: async () => handle,
    })

    expect(await provider.open()).toEqual({ ok: false, problem: 'large' })
    expect(read).not.toHaveBeenCalled()
  })

  it('maps AbortError to cancelled, NotAllowedError to denied, and other errors to unknown', async () => {
    const abortProvider = localFileProvider({
      showOpenFilePicker: async () => {
        throw new DOMException('User cancelled', 'AbortError')
      },
      showSaveFilePicker: async () => {
        throw new DOMException('Permission denied', 'NotAllowedError')
      },
    })

    expect(await abortProvider.open()).toEqual({ ok: false, problem: 'cancelled' })
    expect(await abortProvider.saveAs('orders', '{}')).toEqual({ ok: false, problem: 'denied' })

    const unknownProvider = localFileProvider({
      showOpenFilePicker: async () => {
        throw new Error('disk full')
      },
      showSaveFilePicker: async () => fakeHandle('a.json', '').handle,
    })
    expect(await unknownProvider.open()).toEqual({ ok: false, problem: 'unknown' })
  })

  it('is unavailable when either picker is missing', () => {
    const empty: Pickers = {}
    expect(localFileProvider(empty).available()).toBe(false)
    expect(localFileProvider({ showOpenFilePicker: async () => [] }).available()).toBe(false)
    expect(localFileProvider({ showSaveFilePicker: async () => fakeHandle('a.json', '').handle }).available()).toBe(false)
  })
})
