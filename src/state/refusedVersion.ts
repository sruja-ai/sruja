import { downloadDiagram } from '../io/importExport.ts'
import { tabStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams } from './diagrams.ts'
import { hasUnsavedWork } from './staleTab.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * This tab's version of a diagram whose save was refused, because another tab had saved newer work. The page can be
 * closing at that moment, with no time to say so, so the version is held in the tab's own storage and offered as a
 * download by the next page load. It is never opened or saved as a diagram, so it cannot replace the other tab's work.
 */

export const REFUSED_VERSION_KEY = 'sruja:refused-version'
/** The most text held, in characters. The tab's storage takes about five million, and the undo steps use up to two. */
const ROOM = 2_000_000

type RefusedVersion = { name: string; deleted: boolean; model?: Model }

/** What this page wrote, so that answering an older offer never removes a newer version. */
let written: string | null = null
/** The version last downloaded from this page. It is not offered again. */
let downloaded: { name: string; model: Model } | null = null

/** Removes the held version if it is still the one given. */
function forget(text: string | null, where: StorageLike | null): void {
  try {
    if (text !== null && where?.getItem(REFUSED_VERSION_KEY) === text) where.removeItem(REFUSED_VERSION_KEY)
  } catch {
    // A tab with no readable storage holds nothing.
  }
}

/**
 * Holds the open diagram as it is on screen for the next load of this tab. Holds nothing when this tab changed nothing
 * or its version was downloaded. A version that does not fit is held without its drawing, so the next load can still say
 * that a change was lost, unless an earlier version is there: that one stays.
 */
export function holdRefusedVersion(deleted: boolean, where: StorageLike | null = tabStorage()): void {
  const { id, name } = useDiagrams.getState()
  const { model } = useDiagram.getState()
  if (where === null) return
  if (!hasUnsavedWork({ id, name }) || (downloaded?.model === model && downloaded.name === name)) {
    forget(written, where)
    return
  }
  const whole = JSON.stringify({ name, deleted, model } satisfies RefusedVersion)
  const hold = (text: string): boolean => {
    try {
      where.setItem(REFUSED_VERSION_KEY, text)
      written = text
      return true
    } catch {
      return false
    }
  }
  if (whole.length <= ROOM && hold(whole)) return
  try {
    if (where.getItem(REFUSED_VERSION_KEY) === null) hold(JSON.stringify({ name, deleted } satisfies RefusedVersion))
  } catch {
    // Storage closed to the page: nothing can be held.
  }
}

/** Downloads this tab's version as it is on screen, and stops holding it for the next load. */
export function downloadThisTabsVersion(): void {
  const { model } = useDiagram.getState()
  const { name } = useDiagrams.getState()
  downloadDiagram(model, name)
  downloaded = { name, model }
  forget(written, tabStorage())
}

function readRefusedVersion(text: string | null): RefusedVersion | null {
  try {
    const held: unknown = JSON.parse(text ?? 'null')
    if (!isRecord(held) || typeof held.name !== 'string') return null
    const model = isRecord(held.model) && Array.isArray(held.model.nodes) ? (held.model as Model) : undefined
    return { name: held.name, deleted: held.deleted === true, ...(model && { model }) }
  } catch {
    return null
  }
}

/**
 * Says that a version from before this page load was not kept, and offers it as a download. It is held until the message
 * is answered, so another reload shows it again.
 */
export function offerRefusedVersion(where: StorageLike | null = tabStorage()): void {
  let text: string | null = null
  try {
    text = where?.getItem(REFUSED_VERSION_KEY) ?? null
  } catch {
    return
  }
  const held = readRefusedVersion(text)
  if (held === null) return
  const { name, model } = held
  useUi.getState().toast('error', `Your change to "${name}" was not kept, because the diagram was ${held.deleted ? 'deleted' : 'saved'} in another tab.`, {
    detail: model ? 'You can download your version. It is not in the diagram that is open now.' : 'Your version was too large to hold, so it cannot be downloaded.',
    ...(model && { action: { label: 'Download it', run: () => downloadDiagram(model, name) } }),
    onDismiss: () => forget(text, where),
    stays: true,
  })
}
