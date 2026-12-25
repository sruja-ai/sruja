import { downloadDiagram } from '../io/importExport.ts'
import { tabStorage } from '../io/storage.ts'
import type { StorageLike, StoredDiagram } from '../io/storage.ts'
import { isRecord, isNumber } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams } from './diagrams.ts'
import { carriesWork, hasUnsavedWork } from './staleTab.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * This tab's version of a diagram whose save was refused, because another tab had saved newer work. The page can be
 * closing at that moment, with no time to say so, so the version is held in the tab's own storage and offered as a
 * download by the next page load. It is never opened or saved as a diagram, so it cannot replace the other tab's work.
 * Each page load adds at most one version. The earlier ones stay until their message is answered.
 */

export const REFUSED_VERSION_KEY = 'sruja:refused-version'
/** The most text the versions take together, in characters. The tab's storage takes about five million, and the undo steps use up to two. */
const ROOM = 2_000_000
/** Kept free at the end of the text, so a refusal can still be noted when the rest of the tab's storage has filled up. */
const NOTE_ROOM = 400
/** The most of a diagram's name that a note holds. */
const NOTE_NAME = 80

/** `at` is when it was refused, and names it: no two have the same. One without a model is a note that a version was lost. */
type RefusedVersion = { at: number; name: string; deleted: boolean; model?: Model }

/** The versions this page wrote. They are of the diagram on screen, so a newer one takes their place. */
let ownVersions = new Set<number>()
/** The version last downloaded from this page. It is not offered again. */
let downloaded: { name: string; model: Model } | null = null

function readVersions(where: StorageLike | null): RefusedVersion[] {
  try {
    const held: unknown = JSON.parse(where?.getItem(REFUSED_VERSION_KEY) ?? '[]')
    // An older release held one version, without a list or a time.
    return (Array.isArray(held) ? held : [held]).flatMap((one: unknown) => {
      if (!isRecord(one) || typeof one.name !== 'string') return []
      const model = isRecord(one.model) && Array.isArray(one.model.nodes) ? (one.model as Model) : undefined
      return [{ at: isNumber(one.at) ? one.at : 0, name: one.name, deleted: one.deleted === true, ...(model && { model }) }]
    })
  } catch {
    return []
  }
}

/** Returns whether the versions were stored. What was there before stays when they were not. */
function writeVersions(versions: readonly RefusedVersion[], where: StorageLike | null): boolean {
  const text = JSON.stringify(versions)
  for (const written of [text + ' '.repeat(NOTE_ROOM), text]) {
    try {
      where?.setItem(REFUSED_VERSION_KEY, written)
      return where !== null
    } catch {
      // Tried again without the free room.
    }
  }
  return false
}

const isOwn = ({ at }: RefusedVersion): boolean => ownVersions.has(at)

function forgetOwnVersions(where: StorageLike | null): void {
  if (ownVersions.size === 0) return
  writeVersions(readVersions(where).filter((one) => !isOwn(one)), where)
  ownVersions = new Set()
}

/**
 * Holds the open diagram as it is on screen for the next load of this tab. `kept` is the diagram as it is
 * stored now, which another tab saved. Holds nothing when this tab changed nothing, both made the same change, or the
 * version was downloaded. For a version that does not fit, a note is held that it was lost.
 */
export function holdRefusedVersion(deleted: boolean, kept: StoredDiagram | undefined, where: StorageLike | null = tabStorage()): void {
  const { id, name } = useDiagrams.getState()
  const { model } = useDiagram.getState()
  const isKept = kept !== undefined && !carriesWork(kept, { ...kept, name, model })
  if (isKept || !hasUnsavedWork({ id, name }) || (downloaded?.model === model && downloaded.name === name)) {
    forgetOwnVersions(where)
    return
  }
  const held = readVersions(where)
  const refused = { at: Math.max(Date.now(), ...held.map(({ at }) => at + 1)), name, deleted }
  const versions = [...held.filter((one) => !isOwn(one)), { ...refused, model }]
  if (JSON.stringify(versions).length <= ROOM && writeVersions(versions, where)) {
    ownVersions = new Set([refused.at])
    return
  }
  // What this page held before is still the most that can be downloaded, so only its last note is replaced.
  const others = held.filter((one) => !isOwn(one) || one.model !== undefined)
  if (writeVersions([...others, { ...refused, name: name.slice(0, NOTE_NAME) }], where)) ownVersions.add(refused.at)
}

/** Downloads this tab's version as it is on screen, and stops holding it for the next load. */
export function downloadThisTabsVersion(): void {
  const { model } = useDiagram.getState()
  const { name } = useDiagrams.getState()
  downloadDiagram(model, name)
  downloaded = { name, model }
  forgetOwnVersions(tabStorage())
}

/**
 * Says that a version from before this page load was not kept, and offers it as a download. The newest comes first, and
 * answering its message brings the one before it. Each is held until it is answered, so another reload shows it again.
 */
export function offerRefusedVersion(where: StorageLike | null = tabStorage()): void {
  const held = readVersions(where)
  // Written at every load, which keeps the room for a note.
  writeVersions(held, where)
  const waiting = held.filter((one) => !isOwn(one))
  const version = waiting.at(-1)
  if (version === undefined) return
  const { at, name, deleted, model } = version
  const when = at === 0 ? '' : ` from ${new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
  const said = model ? 'You can download that version. It is not in the diagram that is open now.' : 'That version did not fit in this tab\u2019s storage, so it cannot be downloaded.'
  const more = waiting.length - 1
  useUi.getState().toast('error', `Your change to "${name}"${when} was not kept, because the diagram was ${deleted ? 'deleted' : 'saved'} in another tab.`, {
    detail: more === 0 ? said : `${said} There ${more === 1 ? 'is 1 more change' : `are ${more} more changes`} like this.`,
    ...(model && { action: { label: 'Download it', run: () => downloadDiagram(model, name) } }),
    onDismiss: () => {
      writeVersions(readVersions(where).filter((one) => one.at !== at), where)
      offerRefusedVersion(where)
    },
    stays: true,
  })
}

/** Lets go of what this page wrote, for a test that stands for another page load. */
export function resetForTests(): void {
  ownVersions = new Set()
  downloaded = null
}
