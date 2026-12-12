import { parseModel } from '../model/validate.ts'
import type { Model } from '../model/types.ts'
import { besidesCore, describeLeftOut, packRegistry } from '../packs/registry.ts'
import type { LeftOut, Registry } from '../packs/registry.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { tellOverlapping } from '../state/overlaps.ts'
import { keptUndo } from '../state/undoKeeper.ts'
import { useUi } from '../state/ui.ts'
import { openOf, summariesOf, viewToShow, without } from './diagrams.ts'
import type { Start } from '../state/diagrams.ts'
import { packRefsOf, tellLeftOut } from './importExport.ts'
import { sharedLinkIn } from './share.ts'
import { adoptEarlierSave, blockCount, loadSaved, newDiagramId, pageStorage, previousSaved, saveSaved, serializeSaved, stashUnreadable, UNTITLED_DIAGRAM } from './storage.ts'
import type { Prefs, Saved, StorageLike, Stop, StoredDiagram } from './storage.ts'
import { UNREADABLE_KEY } from './storage.ts'

/** What the app starts from: the open diagram, where its view was left, the list of diagrams, and a few preferences. */
export type Startup = Start & { prefs: Prefs }

/**
 * Opens the diagram that a shared link in the page's address names, and then calls `clear`, which takes the link out of
 * the address: a reload finds the diagram among those kept in this browser, and the key is left in no history. Says
 * whether a link was there. One that opens nothing is said of by the opening, and stays in the address to be tried again.
 */
export async function followSharedLink(hash: string, clear: () => void): Promise<boolean> {
  const link = sharedLinkIn(hash)
  if (!link) return false
  await useDiagrams.getState().openShared(link, clear)
  return true
}

const fresh = (prefs: Prefs = {}): Startup => ({ id: newDiagramId(), name: UNTITLED_DIAGRAM, viewport: null, listing: [], prefs })

/**
 * Puts back the diagram that was open last time, with the packs it lists. A diagram that cannot
 * be read, or that no longer holds together, is set aside rather than erased: a copy of
 * everything as it was saved is kept, the person is told, and the next diagram is opened instead.
 */
export async function restore(storage: StorageLike = pageStorage(), registry: Registry = packRegistry): Promise<Startup> {
  adoptEarlierSave(storage)
  const start = await restoreSaved(storage, registry)
  await offerKeptSave(storage, registry)
  return start
}

async function restoreSaved(storage: StorageLike, registry: Registry): Promise<Startup> {
  const { saved, unreadable } = loadSaved(storage)

  if (unreadable) {
    stashUnreadable(unreadable, storage)
    tell('What was saved could not be read, so you are starting fresh.')
    return fresh()
  }
  if (!saved) return fresh()

  try {
    let remaining = saved
    let copyKept = false
    for (;;) {
      const pick = openOf(remaining)
      // Nothing is left to open: start with an empty diagram, and the preferences as they were.
      if (!pick) return { ...fresh(saved.prefs), listing: summariesOf(remaining) }

      const checked = await check(pick, registry)
      if (checked.ok) {
        // The steps kept with the tab for this diagram come back with it, so a reload takes nothing back.
        await useDiagram.getState().open(checked.model, keptUndo(pick.id))
        for (const leftOut of checked.leftOut) useUi.getState().toast('info', describeLeftOut(leftOut))
        tellLeftOut(pick.name, checked.warnings)
        tellOverlapping(checked.model)
        // The way back to it as it was kept, so a reload, or a new tab, opens where the last one stood.
        const trail = wayBackTo(remaining, pick.id)
        return { id: pick.id, name: pick.name, viewport: viewToShow(pick), listing: summariesOf(remaining), prefs: saved.prefs, ...(trail ? { trail } : {}) }
      }

      // Once, everything as it was saved is kept; then the diagram that does not hold together is set aside.
      if (!copyKept) {
        stashUnreadable(serializeSaved(saved), storage)
        copyKept = true
      }
      remaining = without(remaining, pick.id).saved
      saveSaved(remaining, storage)
      tell(`The diagram "${pick.name}" no longer holds together, so it was set aside.`, checked.errors[0])
    }
  } catch (error) {
    // Whatever went wrong, nothing that was saved is lost by starting fresh over it.
    stashUnreadable(serializeSaved(saved), storage)
    tell('The saved diagram could not be opened, so you are starting fresh.', error instanceof Error ? error.message : undefined)
    return fresh(saved.prefs)
  }
}

/**
 * The way back to the open diagram as it was kept: each diagram above it that is still here, named as it is now rather
 * than as it was when the way back was written. Nothing when none of them is.
 */
function wayBackTo(saved: Saved, open: string): Stop[] | undefined {
  const trail = (saved.trail ?? []).flatMap((stop) => {
    const diagram = saved.diagrams.find((own) => own.id === stop.diagram)
    // One that is gone is no way back, and neither is the open diagram itself.
    return diagram && diagram.id !== open ? [{ diagram: diagram.id, name: diagram.name, block: stop.block }] : []
  })
  return trail.length === 0 ? undefined : trail
}

/**
 * When nothing saved holds anything any more, but the save kept one step back does, offers to
 * open that one: the way back after a page that went wrong saved emptiness over a diagram.
 */
async function offerKeptSave(storage: StorageLike, registry: Registry): Promise<void> {
  if (blockCount(loadSaved(storage)) > 0) return
  const kept = previousSaved(storage).saved?.diagrams.find((diagram) => diagram.model.nodes.length > 0)
  if (!kept) return
  const checked = await check(kept, registry)
  if (!checked.ok) return

  useUi.getState().toast('info', `Nothing saved here holds any blocks, but an earlier save of "${kept.name}" is kept, with ${count(kept.model.nodes.length, 'block')} in it.`, {
    action: { label: 'Open it', run: () => void useDiagrams.getState().importModel(checked.model, `${kept.name} (recovered)`) },
  })
}

/** Checks one saved diagram the way a file is checked, loading the packs it lists first. */
async function check(diagram: StoredDiagram, registry: Registry): Promise<{ ok: true; model: Model; leftOut: LeftOut[]; warnings: string[] } | { ok: false; errors: string[] }> {
  const listed = packRefsOf(diagram.model)
  // The bundled packs are fetched only when the diagram uses one besides core, which is always on.
  if (besidesCore(listed).length > 0) await registry.whenLoaded()
  const active = registry.activeFor(listed)
  const result = await parseModel(diagram.model, active.packs)
  return result.ok ? { ok: true, model: result.model, leftOut: active.leftOut, warnings: result.warnings } : result
}

function tell(message: string, problem?: string): void {
  const kept = `A copy is kept in this browser under "${UNREADABLE_KEY}".`
  useUi.getState().toast('error', message, { detail: [problem, kept].filter(Boolean).join('\n') })
}

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
