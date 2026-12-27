import type { DriveConfig } from './driveProvider.ts'
import { GAPI_SCRIPT, loadScript } from './scripts.ts'

/*
 * Google Picker wrapper for choosing a JSON diagram file or destination folder on Google Drive.
 * Setting `appId` is what grants the narrow `drive.file` scope access to the chosen file or folder.
 */

const JSON_MIME = 'application/json'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

type PickerDoc = { id?: string; name?: string; mimeType?: string }

type PickerCallbackData = {
  action?: string
  docs?: PickerDoc[]
}

type DocsView = {
  setMimeTypes: (mimeTypes: string) => DocsView
  setIncludeFolders?: (included: boolean) => DocsView
  setSelectFolderEnabled?: (enabled: boolean) => DocsView
  setEnableDrives?: (enabled: boolean) => DocsView
}

type PickerInstance = {
  setVisible: (visible: boolean) => void
}

type PickerBuilder = {
  addView: (view: DocsView) => PickerBuilder
  setOAuthToken: (token: string) => PickerBuilder
  setDeveloperKey: (key: string) => PickerBuilder
  setAppId: (appId: string) => PickerBuilder
  setSelectableMimeTypes?: (mimeTypes: string) => PickerBuilder
  setTitle?: (title: string) => PickerBuilder
  setCallback: (callback: (data: PickerCallbackData) => void) => PickerBuilder
  build: () => PickerInstance
}

type GooglePickerApi = {
  ViewId: { DOCS: string; FOLDERS?: string }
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

export type PickedItem = { id: string; name: string; isFolder?: true }

function runPicker(
  picker: GooglePickerApi,
  config: DriveConfig,
  token: string,
  views: DocsView[],
  options: { title: string; selectableMimeTypes?: string; markFolders?: boolean },
): Promise<PickedItem | null> {
  const errorAction = picker.Action.ERROR ?? 'error'
  return new Promise((resolve, reject) => {
    const builder = new picker.PickerBuilder()
    for (const view of views) builder.addView(view)
    builder
      .setOAuthToken(token)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
    builder.setTitle?.(options.title)
    if (options.selectableMimeTypes) builder.setSelectableMimeTypes?.(options.selectableMimeTypes)
    const dialog = builder
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) {
          const chosen = data.docs?.[0]
          if (!chosen?.id || !chosen.name) {
            resolve(null)
            return
          }
          if (options.markFolders && chosen.mimeType === FOLDER_MIME) {
            resolve({ id: chosen.id, name: chosen.name, isFolder: true })
            return
          }
          resolve({ id: chosen.id, name: chosen.name })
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

/** Returns a view of the person's own and shared-with-them files, then one of shared drives. `setEnableDrives(true)` leaves
 * everything but shared drives out of a view, so one view cannot show both. */
function driveViews(makeView: () => DocsView): DocsView[] {
  const sharedDrives = makeView()
  if (!sharedDrives.setEnableDrives) return [makeView()]
  return [makeView(), sharedDrives.setEnableDrives(true)]
}

/** Shows the Google Picker for `.json` files (with folder browsing and Shared Drives when selection filtering is supported) and returns the chosen file, or null if closed. */
export async function pickDriveFile(config: DriveConfig, token: string): Promise<PickedItem | null> {
  const picker = await loadPicker()
  const probe = new picker.PickerBuilder()
  const canFilterSelection = typeof probe.setSelectableMimeTypes === 'function'
  const views = driveViews(() => {
    const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes(canFilterSelection ? `${JSON_MIME},${FOLDER_MIME}` : JSON_MIME)
    if (canFilterSelection) view.setIncludeFolders?.(true)
    return view
  })
  return runPicker(picker, config, token, views, {
    title: 'Open a diagram from Google Drive',
    selectableMimeTypes: canFilterSelection ? JSON_MIME : undefined,
    markFolders: true,
  })
}

/** Shows the Google Picker in folder-selection mode and returns the chosen destination folder, or null if closed. */
export async function pickDriveFolder(config: DriveConfig, token: string): Promise<{ id: string; name: string } | null> {
  const picker = await loadPicker()
  const views = driveViews(() => {
    const view = new picker.DocsView(picker.ViewId.FOLDERS ?? picker.ViewId.DOCS).setMimeTypes(FOLDER_MIME)
    view.setIncludeFolders?.(true)
    view.setSelectFolderEnabled?.(true)
    return view
  })
  return runPicker(picker, config, token, views, {
    title: 'Choose a folder on Google Drive',
  })
}
