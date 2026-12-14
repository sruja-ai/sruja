import type { DriveConfig } from './driveProvider.ts'
import { GAPI_SCRIPT, loadScript } from './scripts.ts'

/*
 * Google Picker wrapper for choosing a JSON diagram file from Google Drive. Passing `appId` is
 * what grants the narrow `drive.file` scope access to the chosen file.
 */

type PickerDoc = { id?: string; name?: string }

type PickerCallbackData = {
  action?: string
  docs?: PickerDoc[]
}

type DocsView = {
  setMimeTypes: (mimeTypes: string) => DocsView
}

type PickerInstance = {
  setVisible: (visible: boolean) => void
}

type PickerBuilder = {
  addView: (view: DocsView) => PickerBuilder
  setOAuthToken: (token: string) => PickerBuilder
  setDeveloperKey: (key: string) => PickerBuilder
  setAppId: (appId: string) => PickerBuilder
  setCallback: (callback: (data: PickerCallbackData) => void) => PickerBuilder
  build: () => PickerInstance
}

type GooglePickerApi = {
  ViewId: { DOCS: string }
  Action: { PICKED: string; CANCEL: string; ERROR?: string }
  DocsView: new (viewId: string) => DocsView
  PickerBuilder: new () => PickerBuilder
}

type GapiApi = {
  load: (name: string, options: { callback: () => void; onerror?: () => void }) => void
}

function googlePicker(): GooglePickerApi | undefined {
  return (globalThis as { google?: { picker?: GooglePickerApi } }).google?.picker
}

function gapiClient(): GapiApi | undefined {
  return (globalThis as { gapi?: GapiApi }).gapi
}

let pickerReady: Promise<GooglePickerApi> | null = null

/** Loads Google's Picker module once so a later click opens it promptly. */
export function loadPicker(): Promise<GooglePickerApi> {
  const present = googlePicker()
  if (present) return Promise.resolve(present)
  pickerReady ??= loadScript(GAPI_SCRIPT)
    .then(
      () =>
        new Promise<GooglePickerApi>((resolve, reject) => {
          const gapi = gapiClient()
          if (!gapi) {
            reject(new Error('Google Picker script did not load.'))
            return
          }
          gapi.load('picker', {
            callback: () => {
              const loaded = googlePicker()
              if (loaded) resolve(loaded)
              else reject(new Error('Google Picker is unavailable.'))
            },
            onerror: () => reject(new Error('Google Picker could not be loaded.')),
          })
        }),
    )
    .catch((error) => {
      pickerReady = null
      throw error
    })
  return pickerReady
}

/** Shows the Google Picker for `.json` files and returns the chosen file's id and name, or null if closed. */
export async function pickDriveFile(config: DriveConfig, token: string): Promise<{ id: string; name: string } | null> {
  const picker = await loadPicker()
  const errorAction = picker.Action.ERROR ?? 'error'
  return new Promise((resolve, reject) => {
    const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes('application/json')
    const dialog = new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) {
          const chosen = data.docs?.[0]
          resolve(chosen?.id && chosen.name ? { id: chosen.id, name: chosen.name } : null)
        } else if (data.action === picker.Action.CANCEL) {
          resolve(null)
        } else if (data.action === errorAction) {
          reject(new Error('Google Picker could not open.'))
        }
      })
      .build()
    dialog.setVisible(true)
  })
}
