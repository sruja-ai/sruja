import { onThisMachine } from '../shareProtocol.ts'
import { driveAuth } from './googleAuth.ts'
import type { DriveApi } from './googleDrive.ts'
import { GSI_SCRIPT, loadScript } from './scripts.ts'
import type { FileProvider, FileRef, Opened, Problem, SaveAsOptions, Written } from './types.ts'

/*
 * Google Drive file provider: browser sign-in via Google Identity Services, file selection via
 * Google Picker, and reads/writes via Drive REST v3. Without all three build-time values, or on an
 * insecure origin outside localhost, the provider reports itself unavailable and shows no buttons.
 */

export type DriveConfig = { clientId: string; apiKey: string; appId: string }

/** Reads Google Drive build-time settings. Returns null unless all three are set and non-blank. */
export function driveConfig(env: Record<string, string | undefined> = {
  VITE_GOOGLE_CLIENT_ID: import.meta.env.VITE_GOOGLE_CLIENT_ID,
  VITE_GOOGLE_API_KEY: import.meta.env.VITE_GOOGLE_API_KEY,
  VITE_GOOGLE_APP_ID: import.meta.env.VITE_GOOGLE_APP_ID,
}): DriveConfig | null {
  const clientId = env.VITE_GOOGLE_CLIENT_ID?.trim() ?? ''
  const apiKey = env.VITE_GOOGLE_API_KEY?.trim() ?? ''
  const appId = env.VITE_GOOGLE_APP_ID?.trim() ?? ''
  if (!clientId || !apiKey || !appId) return null
  return { clientId, apiKey, appId }
}

/** Loads Google's scripts ahead of the click, so the sign-in popup opens inside the click and isn't blocked. */
export function warmDrive(): void {
  if (typeof document === 'undefined') return
  void loadScript(GSI_SCRIPT).catch(() => undefined)
  void import('./googlePicker.ts').then(({ loadPicker }) => loadPicker()).catch(() => undefined)
}

/** A provider that opens and saves diagram files on Google Drive. */
export function driveProvider(config: DriveConfig | null = driveConfig(), page?: string): FileProvider {
  const auth = config ? driveAuth(config) : null
  const api: DriveApi | null = auth
    ? {
        fetch: (...args) => fetch(...args),
        token: () => auth.token(),
        renew: () => auth.renew(),
      }
    : null

  return {
    id: 'drive',
    label: 'Google Drive',

    available: () => config !== null && allowedOrigin(page ?? currentPage()),

    async open(): Promise<Opened> {
      if (!config || !auth || !api) return { ok: false, problem: 'unknown' }
      try {
        const tok = await auth.token()
        if (tok === null) return { ok: false, problem: auth.closed() ? 'cancelled' : 'denied' }
        const { pickDriveFile } = await appPart(import('./googlePicker.ts'))
        const chosen = await pickDriveFile(config, tok)
        if (!chosen) return { ok: false, problem: 'cancelled' }
        if (chosen.isFolder) return { ok: false, problem: 'folder' }
        const { readDriveFile } = await appPart(import('./googleDrive.ts'))
        return await readDriveFile(api, chosen.id)
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },

    async save(ref: FileRef, text: string, force = false): Promise<Written> {
      if (!auth || !api) return { ok: false, problem: 'unknown' }
      try {
        // Start sign-in inside the user gesture, before loading the Drive client.
        if (await auth.token() === null) return { ok: false, problem: auth.closed() ? 'cancelled' : 'denied' }
        const { updateDriveFile } = await appPart(import('./googleDrive.ts'))
        const written = await updateDriveFile(api, ref, text, force)
        if (!written.ok && written.problem === 'denied' && auth.closed()) return { ok: false, problem: 'cancelled' }
        return written
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },

    async saveAs(suggested: string, text: string, options?: SaveAsOptions): Promise<Written> {
      if (!config || !auth || !api) return { ok: false, problem: 'unknown' }
      const name = /\.json$/i.test(suggested) ? suggested : `${suggested}.json`
      try {
        const tok = await auth.token()
        if (tok === null) return { ok: false, problem: auth.closed() ? 'cancelled' : 'denied' }
        let parentId: string | undefined
        if (options?.pickFolder) {
          const { pickDriveFolder } = await appPart(import('./googlePicker.ts'))
          const folder = await pickDriveFolder(config, tok)
          if (!folder) return { ok: false, problem: 'cancelled' }
          parentId = folder.id
        }
        const { createDriveFile, createDriveFolder } = await appPart(import('./googleDrive.ts'))
        const folderName = options?.newFolder?.trim()
        if (folderName) {
          const created = await createDriveFolder(api, folderName, parentId)
          if (!created.ok) return created
          parentId = created.id
        }
        return await createDriveFile(api, name, text, parentId)
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },
  }
}

class AppPartMissing extends Error {}

/** Resolves to the imported module, or throws `AppPartMissing`: an import that does not arrive is a TypeError, as is a request that found no network. */
function appPart<T>(loading: Promise<T>): Promise<T> {
  return loading.catch(() => { throw new AppPartMissing() })
}

function problemOf(error: unknown): Problem {
  // Without a network nothing loads, and a reload would not help.
  if (error instanceof AppPartMissing) return navigator.onLine === false ? 'offline' : 'unloaded'
  return error instanceof TypeError ? 'offline' : 'unknown'
}

function currentPage(): string {
  return typeof location === 'undefined' ? '' : location.href
}

function allowedOrigin(page: string): boolean {
  try {
    const url = new URL(page)
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && onThisMachine(page)
  } catch {
    return false
  }
}
