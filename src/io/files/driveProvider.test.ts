import { afterEach, describe, expect, it } from 'vitest'
import { driveConfig, driveProvider } from './driveProvider.ts'
import type { DriveConfig } from './driveProvider.ts'
import { pickDriveFile } from './googlePicker.ts'
import { loadScript } from './scripts.ts'
import type { ScriptDoc } from './scripts.ts'

type FakeScript = {
  src: string
  async: boolean
  onload: (() => void) | null
  onerror: (() => void) | null
  removed: boolean
  remove: () => void
}

function fakeDocument() {
  const appended: FakeScript[] = []
  const doc: ScriptDoc = {
    createElement: (() => {
      const script: FakeScript = {
        src: '',
        async: false,
        onload: null,
        onerror: null,
        removed: false,
        remove() {
          script.removed = true
        },
      }
      return script
    }) as unknown as Document['createElement'],
    head: {
      appendChild: ((node: FakeScript) => {
        appended.push(node)
        return node
      }) as unknown as HTMLHeadElement['appendChild'],
    } as unknown as Document['head'],
  }
  return { doc, appended }
}

const VALID_CONFIG: DriveConfig = {
  clientId: '12345-abc.apps.googleusercontent.com',
  apiKey: 'AIzaSyFakeKey',
  appId: '12345',
}

describe('Google Drive configuration and provider availability', () => {
  it('returns null from driveConfig when any of the three values is missing or blank', () => {
    expect(driveConfig({})).toBeNull()
    expect(driveConfig({ VITE_GOOGLE_CLIENT_ID: 'c', VITE_GOOGLE_API_KEY: 'k' })).toBeNull()
    expect(driveConfig({ VITE_GOOGLE_CLIENT_ID: 'c', VITE_GOOGLE_API_KEY: '   ', VITE_GOOGLE_APP_ID: 'a' })).toBeNull()
    expect(driveConfig({ VITE_GOOGLE_CLIENT_ID: '', VITE_GOOGLE_API_KEY: 'k', VITE_GOOGLE_APP_ID: 'a' })).toBeNull()
  })

  it('returns the trimmed DriveConfig when all three values are set', () => {
    expect(
      driveConfig({
        VITE_GOOGLE_CLIENT_ID: ' 123-client ',
        VITE_GOOGLE_API_KEY: ' key-abc ',
        VITE_GOOGLE_APP_ID: ' 987654 ',
      }),
    ).toEqual({
      clientId: '123-client',
      apiKey: 'key-abc',
      appId: '987654',
    })
  })

  it('is unavailable without config, and checks https or local http when configured', () => {
    expect(driveProvider(null, 'https://sruja.ai/').available()).toBe(false)
    expect(driveProvider(VALID_CONFIG, 'https://sruja.ai/').available()).toBe(true)
    expect(driveProvider(VALID_CONFIG, 'http://localhost:5173/').available()).toBe(true)
    expect(driveProvider(VALID_CONFIG, 'http://127.0.0.1:5173/').available()).toBe(true)
    expect(driveProvider(VALID_CONFIG, 'http://example.com/').available()).toBe(false)
    expect(driveProvider(VALID_CONFIG, '').available()).toBe(false)

    const provider = driveProvider(VALID_CONFIG, 'https://sruja.ai/')
    expect(provider.id).toBe('drive')
    expect(provider.label).toBe('Google Drive')
  })
})

describe('on-demand script loading', () => {
  it('appends only one script element and returns the same promise for repeated calls', async () => {
    const { doc, appended } = fakeDocument()
    const src = 'https://accounts.google.com/gsi/client'

    const first = loadScript(src, doc)
    const second = loadScript(src, doc)

    expect(second).toBe(first)
    expect(appended).toHaveLength(1)
    expect(appended[0]?.src).toBe(src)
    expect(appended[0]?.async).toBe(true)

    appended[0]?.onload?.()
    await expect(first).resolves.toBeUndefined()
    await expect(second).resolves.toBeUndefined()
  })

  it('removes a script that did not load so a later attempt can try again', async () => {
    const { doc, appended } = fakeDocument()
    const src = 'https://apis.google.com/js/api.js'

    const first = loadScript(src, doc)
    appended[0]?.onerror?.()
    await expect(first).rejects.toThrow()
    expect(appended[0]?.removed).toBe(true)

    const second = loadScript(src, doc)
    expect(second).not.toBe(first)
    expect(appended).toHaveLength(2)
    appended[1]?.onload?.()
    await expect(second).resolves.toBeUndefined()
  })
})

describe('Google Picker error and loaded events', () => {
  const originalGoogle = (globalThis as { google?: unknown }).google

  afterEach(() => {
    ;(globalThis as { google?: unknown }).google = originalGoogle
  })

  function installFakePicker(events: Array<{ action: string; docs?: Array<{ id: string; name: string }> }>) {
    ;(globalThis as { google?: unknown }).google = {
      picker: {
        ViewId: { DOCS: 'docs' },
        Action: { PICKED: 'picked', CANCEL: 'cancel', ERROR: 'error', LOADED: 'loaded' },
        DocsView: class {
          setMimeTypes() {
            return this
          }
        },
        PickerBuilder: class {
          private cb: ((data: { action: string; docs?: Array<{ id: string; name: string }> }) => void) | null = null
          addView() {
            return this
          }
          setOAuthToken() {
            return this
          }
          setDeveloperKey() {
            return this
          }
          setAppId() {
            return this
          }
          setCallback(cb: (data: { action: string; docs?: Array<{ id: string; name: string }> }) => void) {
            this.cb = cb
            return this
          }
          build() {
            return {
              setVisible: () => {
                for (const event of events) this.cb?.(event)
              },
            }
          }
        },
      },
    }
  }

  it('rejects when Google Picker reports an error action instead of hanging', async () => {
    installFakePicker([{ action: 'error' }])

    await expect(pickDriveFile(VALID_CONFIG, 'tok-1')).rejects.toThrow()
  })

  it('ignores non-terminal loaded events and resolves when a file is picked', async () => {
    installFakePicker([{ action: 'loaded' }, { action: 'picked', docs: [{ id: 'f-9', name: 'orders.json' }] }])

    await expect(pickDriveFile(VALID_CONFIG, 'tok-1')).resolves.toEqual({ id: 'f-9', name: 'orders.json' })
  })
})

describe('Google Drive sign-in window dismissal vs blocked pop-up', () => {
  const originalGoogle = (globalThis as { google?: unknown }).google

  afterEach(() => {
    ;(globalThis as { google?: unknown }).google = originalGoogle
  })

  function installFakeAuth(errorType: string) {
    ;(globalThis as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initTokenClient: (config: { error_callback?: (error: { type?: string }) => void }) => ({
            requestAccessToken: () => {
              config.error_callback?.({ type: errorType })
            },
          }),
        },
      },
    }
  }

  it('returns cancelled when the person closes the sign-in window during Save to Google Drive', async () => {
    installFakeAuth('popup_closed')
    const provider = driveProvider(VALID_CONFIG, 'https://sruja.ai/')

    expect(await provider.saveAs('orders', '{}')).toEqual({ ok: false, problem: 'cancelled' })
  })

  it('returns denied when the sign-in pop-up is blocked during Save to Google Drive', async () => {
    installFakeAuth('popup_blocked')
    const provider = driveProvider(VALID_CONFIG, 'https://sruja.ai/')

    expect(await provider.saveAs('orders', '{}')).toEqual({ ok: false, problem: 'denied' })
  })
})
