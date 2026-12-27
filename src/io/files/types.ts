/*
 * The small contract every place a diagram file can be kept implements: open from its chooser, save
 * back to a file already chosen, or save as a new one.
 */

export type ProviderId = 'local' | 'drive' | 'link'

/** Where a diagram's file is. `version` is what the provider last said about it: a lastModified time, Drive's `version`, or the local link's revision of the file. */
export type FileRef = { provider: ProviderId; id: string; name: string; version: string | null }

/** `unloaded`: a file of the app itself did not arrive, most often because the page was opened before an update. */
export type Problem = 'unloaded' | 'cancelled' | 'conflict' | 'gone' | 'notFound' | 'forbidden' | 'folder' | 'large' | 'denied' | 'offline' | 'unknown'

export type Opened = { ok: true; ref: FileRef; text: string } | { ok: false; problem: Problem }

export type Written = { ok: true; ref: FileRef } | { ok: false; problem: Problem }

export type SaveAsOptions = {
  /** When true, ask the provider to open a folder chooser before creating the file. */
  pickFolder?: boolean
  /** When non-blank, create a new folder with this name (at the top of Drive, or inside the chosen folder) and save the file in it. */
  newFolder?: string
}

/** `open` and `saveAs` show the provider's own chooser, so they are called straight from a click. */
export type FileProvider = {
  id: ProviderId
  /** As said in a sentence: "this computer", "Google Drive". */
  label: string
  available: () => boolean
  /** Whether this provider still holds the in-memory handle needed to write `ref` back. Omitted when refs survive a reload. */
  holds?: (ref: FileRef) => boolean
  /** Whether the Library offers this place to open from and save to. Omitted: it does. A file the page was started with (the local link) is not chosen there. */
  inLibrary?: boolean
  /** Whether "Save over it" may write over a file changed elsewhere. Omitted: it may. The local link never does: both versions are kept. */
  forceAllowed?: boolean
  open: () => Promise<Opened>
  save: (ref: FileRef, text: string, force?: boolean) => Promise<Written>
  saveAs: (suggested: string, text: string, options?: SaveAsOptions) => Promise<Written>
}
