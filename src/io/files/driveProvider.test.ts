import { afterEach, describe, expect, it, vi } from 'vitest'
import { driveConfig, driveProvider } from './driveProvider.ts'
import type { DriveConfig } from './driveProvider.ts'
import { pickDriveFile, pickDriveFolder } from './googlePicker.ts'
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
  afterEach(() => vi.unstubAllEnvs())

  it('reads the three Drive settings from the build environment by default', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', VALID_CONFIG.clientId)
    vi.stubEnv('VITE_GOOGLE_API_KEY', VALID_CONFIG.apiKey)
    vi.stubEnv('VITE_GOOGLE_APP_ID', VALID_CONFIG.appId)
    expect(driveConfig()).toEqual(VALID_CONFIG)

    vi.stubEnv('VITE_GOOGLE_APP_ID', undefined)
    expect(driveConfig()).toBeNull()
  })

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

describe('a page opened before an update', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.doUnmock('./googlePicker.ts')
    vi.doUnmock('./googleAuth.ts')
    vi.resetModules()
  })

  it('says a part of the app is missing, not that Google Drive is out of reach', async () => {
    vi.resetModules()
    vi.doMock('./googleAuth.ts', () => ({ driveAuth: () => ({ token: async () => 'tok-1', renew: async () => 'tok-1', closed: () => false }) }))
    vi.doMock('./googlePicker.ts', () => {
      throw new TypeError('Failed to fetch dynamically imported module')
    })
    const { driveProvider: freshProvider } = await import('./driveProvider.ts')
    const drive = freshProvider(VALID_CONFIG, 'https://app.example/')

    await expect(drive.open()).resolves.toEqual({ ok: false, problem: 'unloaded' })
    await expect(drive.saveAs('orders', '{}', { pickFolder: true })).resolves.toEqual({ ok: false, problem: 'unloaded' })

    vi.stubGlobal('navigator', { onLine: false })
    await expect(drive.open()).resolves.toEqual({ ok: false, problem: 'offline' })
  })
})

describe('Google Picker error, folder browsing, and folder selection', () => {
  const originalGoogle = (globalThis as { google?: unknown }).google
  const originalFetch = globalThis.fetch

  afterEach(() => {
    ;(globalThis as { google?: unknown }).google = originalGoogle
    globalThis.fetch = originalFetch
  })

  function installFakePicker(events: Array<{ action: string; docs?: Array<{ id: string; name: string }> }>) {
    const recorded: {
      viewId?: string
      mimeTypes?: string
      includeFolders?: boolean
      selectFolderEnabled?: boolean
      /** For each view added, in order, whether it shows shared drives only. */
      sharedDrivesOnly: boolean[]
      selectableMimeTypes?: string
      title?: string
    } = { sharedDrivesOnly: [] }
    ;(globalThis as { google?: unknown }).google = {
      picker: {
        ViewId: { DOCS: 'docs', FOLDERS: 'folders' },
        Action: { PICKED: 'picked', CANCEL: 'cancel', ERROR: 'error', LOADED: 'loaded' },
        DocsView: class {
          sharedDrivesOnly = false
          constructor(viewId: string) {
            recorded.viewId = viewId
          }
          setMimeTypes(value: string) {
            recorded.mimeTypes = value
            return this
          }
          setIncludeFolders(value: boolean) {
            recorded.includeFolders = value
            return this
          }
          setSelectFolderEnabled(value: boolean) {
            recorded.selectFolderEnabled = value
            return this
          }
          setEnableDrives(value: boolean) {
            this.sharedDrivesOnly = value
            return this
          }
        },
        PickerBuilder: class {
          private cb: ((data: { action: string; docs?: Array<{ id: string; name: string }> }) => void) | null = null
          addView(view: { sharedDrivesOnly: boolean }) {
            recorded.sharedDrivesOnly.push(view.sharedDrivesOnly)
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
          setSelectableMimeTypes(value: string) {
            recorded.selectableMimeTypes = value
            return this
          }
          setTitle(value: string) {
            recorded.title = value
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
    return recorded
  }

  it('rejects when Google Picker reports an error action instead of hanging', async () => {
    installFakePicker([{ action: 'error' }])

    await expect(pickDriveFile(VALID_CONFIG, 'tok-1')).rejects.toThrow()
  })

  it('shows My Drive first and then shared drives when picking a JSON diagram file', async () => {
    const recorded = installFakePicker([
      { action: 'loaded' },
      { action: 'picked', docs: [{ id: 'f-9', name: 'orders.json' }] },
    ])

    await expect(pickDriveFile(VALID_CONFIG, 'tok-1')).resolves.toEqual({ id: 'f-9', name: 'orders.json' })
    expect(recorded).toMatchObject({
      viewId: 'docs',
      mimeTypes: 'application/json,application/vnd.google-apps.folder',
      includeFolders: true,
      sharedDrivesOnly: [false, true],
      selectableMimeTypes: 'application/json',
    })
  })

  it('offers folders of My Drive first and then of shared drives as a destination', async () => {
    const recorded = installFakePicker([{ action: 'picked', docs: [{ id: 'dir-7', name: 'Architectures' }] }])

    await expect(pickDriveFolder(VALID_CONFIG, 'tok-1')).resolves.toEqual({ id: 'dir-7', name: 'Architectures' })
    expect(recorded).toMatchObject({
      viewId: 'folders',
      mimeTypes: 'application/vnd.google-apps.folder',
      includeFolders: true,
      selectFolderEnabled: true,
      sharedDrivesOnly: [false, true],
    })
  })

  it('saves to My Drive root by default, and uses the folder picker when pickFolder is true', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ id: 'new-1', name: 'orders.json', version: '1' }), { status: 200 }))
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const installAuth = () => {
      ;(globalThis as { google?: Record<string, unknown> }).google = {
        ...(globalThis as { google?: Record<string, unknown> }).google,
        accounts: {
          oauth2: {
            initTokenClient: (config: { callback: (r: { access_token: string; expires_in: number }) => void }) => ({
              requestAccessToken: () => config.callback({ access_token: 'tok-1', expires_in: 3600 }),
            }),
          },
        },
      }
    }

    const provider = driveProvider(VALID_CONFIG, 'https://sruja.ai/')

    // Saving with no pickFolder option writes directly to My Drive root (no folder picker needed),
    // and avoids doubling an uppercase .JSON extension.
    installFakePicker([{ action: 'error' }])
    installAuth()
    const inRoot = await provider.saveAs('Orders.JSON', '{"nodes":[]}')
    expect(inRoot).toEqual({ ok: true, ref: { provider: 'drive', id: 'new-1', name: 'orders.json', version: '1' } })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const rootBody = String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1]?.body ?? '')
    expect(rootBody).toContain(JSON.stringify({ name: 'Orders.JSON', mimeType: 'application/json' }))

    // With pickFolder: true, closing the folder picker cancels without uploading.
    installFakePicker([{ action: 'cancel' }])
    installAuth()
    const cancelled = await provider.saveAs('orders', '{"nodes":[]}', { pickFolder: true })
    expect(cancelled).toEqual({ ok: false, problem: 'cancelled' })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // With pickFolder: true, picking a folder uploads the file with that folder as its parent.
    installFakePicker([{ action: 'picked', docs: [{ id: 'dir-9', name: 'Diagrams' }] }])
    installAuth()
    const inFolder = await provider.saveAs('orders', '{"nodes":[]}', { pickFolder: true })
    expect(inFolder).toEqual({ ok: true, ref: { provider: 'drive', id: 'new-1', name: 'orders.json', version: '1' } })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    const folderBody = String((fetchSpy.mock.calls[1] as unknown as [string, RequestInit])[1]?.body ?? '')
    expect(folderBody).toContain(JSON.stringify({ name: 'orders.json', mimeType: 'application/json', parents: ['dir-9'] }))
  })

  it('creates a new folder (in My Drive or inside a picked parent) and saves the diagram inside it', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'new-dir-1', name: 'Architecture' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'file-1', name: 'orders.json', version: '1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'new-dir-2', name: 'Q1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'file-2', name: 'orders.json', version: '1' }), { status: 200 }))
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const installAuth = () => {
      ;(globalThis as { google?: Record<string, unknown> }).google = {
        ...(globalThis as { google?: Record<string, unknown> }).google,
        accounts: {
          oauth2: {
            initTokenClient: (config: { callback: (r: { access_token: string; expires_in: number }) => void }) => ({
              requestAccessToken: () => config.callback({ access_token: 'tok-1', expires_in: 3600 }),
            }),
          },
        },
      }
    }

    const provider = driveProvider(VALID_CONFIG, 'https://sruja.ai/')

    // Create a top-level folder in My Drive and save inside it (no Picker needed).
    installFakePicker([{ action: 'error' }])
    installAuth()
    const inNewTop = await provider.saveAs('orders', '{"nodes":[]}', { newFolder: ' Architecture ' })
    expect(inNewTop).toEqual({ ok: true, ref: { provider: 'drive', id: 'file-1', name: 'orders.json', version: '1' } })
    expect(String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1]?.body ?? '')).toBe(
      JSON.stringify({ name: 'Architecture', mimeType: 'application/vnd.google-apps.folder' }),
    )
    expect(String((fetchSpy.mock.calls[1] as unknown as [string, RequestInit])[1]?.body ?? '')).toContain(
      JSON.stringify({ name: 'orders.json', mimeType: 'application/json', parents: ['new-dir-1'] }),
    )

    // With pickFolder: true, cancelling Picker creates neither a folder nor a file.
    installFakePicker([{ action: 'cancel' }])
    installAuth()
    expect(await provider.saveAs('orders', '{"nodes":[]}', { pickFolder: true, newFolder: 'Q1' })).toEqual({
      ok: false,
      problem: 'cancelled',
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)

    // With pickFolder: true and a picked parent, creates subfolder inside parent and saves the file inside the subfolder.
    installFakePicker([{ action: 'picked', docs: [{ id: 'parent-5', name: 'Team Drive' }] }])
    installAuth()
    const inSub = await provider.saveAs('orders', '{"nodes":[]}', { pickFolder: true, newFolder: 'Q1' })
    expect(inSub).toEqual({ ok: true, ref: { provider: 'drive', id: 'file-2', name: 'orders.json', version: '1' } })
    expect(String((fetchSpy.mock.calls[2] as unknown as [string, RequestInit])[1]?.body ?? '')).toBe(
      JSON.stringify({ name: 'Q1', mimeType: 'application/vnd.google-apps.folder', parents: ['parent-5'] }),
    )
    expect(String((fetchSpy.mock.calls[3] as unknown as [string, RequestInit])[1]?.body ?? '')).toContain(
      JSON.stringify({ name: 'orders.json', mimeType: 'application/json', parents: ['new-dir-2'] }),
    )
  })

  it('falls back to JSON-only view and refuses folder docs when setSelectableMimeTypes is unavailable', async () => {
    let seenMimeTypes: string | undefined
    let includedFolders: boolean | undefined
    ;(globalThis as { google?: unknown }).google = {
      picker: {
        ViewId: { DOCS: 'docs' },
        Action: { PICKED: 'picked', CANCEL: 'cancel', ERROR: 'error' },
        DocsView: class {
          setMimeTypes(value: string) {
            seenMimeTypes = value
            return this
          }
          setIncludeFolders(value: boolean) {
            includedFolders = value
            return this
          }
        },
        PickerBuilder: class {
          private cb: ((data: { action: string; docs?: Array<{ id: string; name: string; mimeType?: string }> }) => void) | null = null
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
          setCallback(cb: (data: { action: string; docs?: Array<{ id: string; name: string; mimeType?: string }> }) => void) {
            this.cb = cb
            return this
          }
          build() {
            return {
              setVisible: () => {
                this.cb?.({
                  action: 'picked',
                  docs: [{ id: 'dir-1', name: 'Shared folder', mimeType: 'application/vnd.google-apps.folder' }],
                })
              },
            }
          }
        },
      },
    }

    await expect(pickDriveFile(VALID_CONFIG, 'tok-1')).resolves.toEqual({
      id: 'dir-1',
      name: 'Shared folder',
      isFolder: true,
    })
    expect(seenMimeTypes).toBe('application/json')
    expect(includedFolders).toBeUndefined()

    // Opening through driveProvider turns a picked folder into the 'folder' problem instead of silent cancel.
    ;(globalThis as { google?: Record<string, unknown> }).google = {
      ...(globalThis as { google?: Record<string, unknown> }).google,
      accounts: {
        oauth2: {
          initTokenClient: (config: { callback: (r: { access_token: string; expires_in: number }) => void }) => ({
            requestAccessToken: () => config.callback({ access_token: 'tok-1', expires_in: 3600 }),
          }),
        },
      },
    }
    const provider = driveProvider(VALID_CONFIG, 'https://sruja.ai/')
    expect(await provider.open()).toEqual({ ok: false, problem: 'folder' })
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

  it('starts sign-in synchronously on Save and respects dismissal before loading Drive', async () => {
    installFakeAuth('popup_closed')
    const provider = driveProvider(VALID_CONFIG, 'https://sruja.ai/')
    const saving = provider.save({ provider: 'drive', id: 'file', name: 'orders.json', version: '1' }, '{}')
    // Only the original click can open the popup. A deferred request would see the blocked response.
    installFakeAuth('popup_blocked')
    expect(await saving).toEqual({ ok: false, problem: 'cancelled' })
  })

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
