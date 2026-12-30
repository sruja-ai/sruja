import { parseSaved, watchSaved } from '../io/storage.ts'
import type { Saved, StoredDiagram } from '../io/storage.ts'
import { markVersionMissed } from '../io/versionMissed.ts'
import { stableText } from '../model/stableText.ts'
import type { Model } from '../model/types.ts'
import { nextSeq } from './editClock.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * Two tabs in one browser keep their diagrams in the same place, and each one saves the diagram on
 * its screen without knowing of the other. A tab that has fallen behind — the page was opened
 * before, or its last save lost the race — would write its own drawing over the newer one and
 * nothing would say so. What this tab last saw or last wrote is remembered here, so the saves can
 * ask before writing, and a tab that has fallen behind keeps its version on screen, with a way to
 * download it, instead of putting it over what another tab kept.
 */

/** The save this tab read at boot, or the last one this tab wrote: what it believes is kept. */
let baseline: Saved | null = null

/** Set once this tab has fallen behind: nothing here writes again until the page is reloaded. */
let stale = false

/** The text of the last save this tab wrote, or null before the first. Storage that holds any other text was written by another tab. */
let lastWritten: string | null = null

/** For each diagram and system that another tab changed, made or deleted: when this tab found out, in the order of its own edits (editClock.ts). */
const changedElsewhere = new Map<string, number>()

/** The save the page just read back, at boot: what this tab knows from here on. */
export function noteLoaded(saved: Saved | null): void {
  baseline = saved
  lastWritten = null
  changedElsewhere.clear()
}

/**
 * The save this tab has just written: what it knows from here on. Such a save carries what other tabs saved in the
 * diagrams that are not open here, so what they changed is noted first: the new baseline no longer shows it.
 */
export function noteAuthored(saved: Saved, written: string | null = null, replaced: string | null = null): void {
  const foreign = replaced !== null && replaced !== lastWritten
  const previous = foreign ? parseSaved(replaced).saved ?? null : baseline
  if (foreign) noteChangedElsewhere(previous ?? undefined)
  if (replaced !== null && previous) {
    const changed = changedDiagramIds(previous, saved)
    if (changed.length || diagramSetChanged(previous, saved)) {
      // Loaded on the first save that has something to record. A static import would put the IndexedDB
      // version store in the shared startup chunk, and a save that moved only `open` or a timestamp
      // would still download it on a cold start. After a deployment the old chunk address is gone:
      // say so, as a refused IndexedDB write does, instead of skipping the version without a word.
      void import('../io/localVersions.ts').then(({ trackVersions }) => trackVersions(previous, saved)).catch(() => {
        for (const id of changed) markVersionMissed(id)
      })
    }
  }
  lastWritten = written
  baseline = saved
}

/** The diagrams whose model a save changed, in the order of the previous save. A model that is the same by content is not changed. */
function changedDiagramIds(previous: Saved, saved: Saved): string[] {
  const byId = new Map(saved.diagrams.map(diagram => [diagram.id, diagram]))
  return previous.diagrams.flatMap(diagram => {
    const next = byId.get(diagram.id)
    return next && next.model !== diagram.model && JSON.stringify(next.model) !== JSON.stringify(diagram.model) ? [diagram.id] : []
  })
}

/** True when a save removed a diagram or added one, so version tracking must update what it keeps for deleted diagrams. */
function diagramSetChanged(previous: Saved, saved: Saved): boolean {
  return previous.diagrams.length !== saved.diagrams.length || previous.diagrams.some(diagram => !saved.diagrams.some(one => one.id === diagram.id))
}

/** Marks every diagram and system of `fresh` that differs from what this tab last knew. */
function noteChangedElsewhere(fresh: Saved | undefined): void {
  if (baseline === null || fresh === undefined || fresh === baseline) return
  const at = nextSeq()
  const known = new Map(baseline.diagrams.map((diagram) => [diagram.id, diagram]))
  const kept = new Map(fresh.diagrams.map((diagram) => [diagram.id, diagram]))
  for (const id of new Set([...known.keys(), ...kept.keys()])) {
    const [one, other] = [known.get(id), kept.get(id)]
    if (carriesWork(one && other ? withGrownHeights(one, other) : one, other)) changedElsewhere.set(id, at)
  }
  for (const id of new Set([...Object.keys(baseline.systems), ...Object.keys(fresh.systems)])) {
    const [one, other] = [baseline.systems[id], fresh.systems[id]]
    // The other fields of a system change when it is only looked at.
    if (one?.name !== other?.name || one?.rootDiagramId !== other?.rootDiagramId) changedElsewhere.set(id, at)
  }
}

/**
 * Returns `diagram` with the greater height of each block that `kept` has at the same place and width. A block grows to
 * fit its words when a tab first shows it, so a tab that only looks saves such heights. A block made taller by hand reads
 * the same, so whoever writes a diagram over `kept` must carry these heights along.
 */
export function withGrownHeights(diagram: StoredDiagram, kept: StoredDiagram): StoredDiagram {
  const layout = Object.fromEntries(
    Object.entries(diagram.model.layout).map(([id, box]) => {
      const grown = kept.model.layout[id]
      return [id, grown && grown.x === box.x && grown.y === box.y && grown.w === box.w && grown.h > box.h ? { ...box, h: grown.h } : box]
    }),
  )
  return { ...diagram, model: { ...diagram.model, layout } }
}

/**
 * Returns the first of these diagrams and systems that another tab changed, made or deleted after the edit numbered
 * `seq`, or undefined when there is none. `fresh` is the save as it is kept now.
 */
export function changedElsewhereSince(seq: number, ids: readonly string[], fresh: Saved): string | undefined {
  noteChangedElsewhere(fresh)
  return ids.find((id) => (changedElsewhere.get(id) ?? 0) > seq)
}

/** Whether this tab has fallen behind and is holding its version apart until the page is reloaded. */
export function isStale(): boolean {
  return stale
}

/** How what is kept now stands against what this tab last knew of the diagram `id`. Nothing handed in is nothing readable. */
export function takenOverBy(id: string, fresh: Saved | null | undefined, pending?: Model): 'clean' | 'changed' | 'deleted' {
  if (baseline === null || id === '') return 'clean'
  const known = baseline.diagrams.find((diagram) => diagram.id === id)
  // Nothing was known of it here — a diagram this tab has never read or written — so there is
  // nothing of this tab's to write over, and the save may go ahead.
  if (known === undefined) return 'clean'
  // Nothing readable is kept — storage was emptied, or holds text that cannot be made sense of.
  // There is no newer version to be stale against, and writing is how the app mends such storage.
  if (fresh === null || fresh === undefined) return 'clean'
  const kept = fresh.diagrams.find((diagram) => diagram.id === id)
  if (kept === undefined) return 'deleted'
  return carriesWork(known, kept, pending) ? 'changed' : 'clean'
}

/** Whether two values hold the same content. A file and a check at startup can write the same diagram with its keys in another order. */
const sameContent = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other) || stableText(one) === stableText(other)

/**
 * Both canvases may independently measure the same text height on startup. Ignore a
 * changed height only if the pending write preserves it. A manual resize also changes
 * height, so dropping all heights would silently undo another tab's resize.
 */
export function carriesWork(known: StoredDiagram | undefined, kept: StoredDiagram | undefined, pending?: Model): boolean {
  if (known === undefined || kept === undefined) return known !== kept
  if (known.name !== kept.name || known.systemId !== kept.systemId || !sameContent(known.parent, kept.parent)) return true
  if (sameContent(known.model, kept.model)) return false
  if (!pending) return true
  const layout = { ...known.model.layout }
  for (const [id, box] of Object.entries(layout)) {
    const height = kept.model.layout[id]?.h
    if (height !== undefined && height === pending.layout[id]?.h) layout[id] = { ...box, h: height }
  }
  return !sameContent({ ...known.model, layout }, kept.model)
}

/** Whether the open diagram holds work this tab has not read or written back yet. */
export function hasUnsavedWork(open: { id: string; name: string }): boolean {
  if (baseline === null || open.id === '') return true
  const known = baseline.diagrams.find((diagram) => diagram.id === open.id)
  if (known === undefined) return true
  return carriesWork(known, { ...known, name: open.name, model: useDiagram.getState().model })
}

/** Whether two kept diagrams are the same one, apart from the moment of their last save. */
export function sameRecord(one: StoredDiagram | undefined, other: StoredDiagram | undefined): boolean {
  if (one === undefined || other === undefined) return one === other
  if (one === other) return true
  return (
    one.name === other.name &&
    one.systemId === other.systemId &&
    sameContent(one.parent, other.parent) &&
    sameContent(one.model, other.model) &&
    sameContent(one.viewport, other.viewport)
  )
}

/**
 * Whether a save carries the open diagram exactly as it is kept now. It does when a landing writes
 * back the newer version it has just read — and when both sides no longer name the diagram at all,
 * as when a removal is written back.
 */
export function keptEquals(saved: Saved, fresh: Saved | null | undefined, id: string): boolean {
  const mine = saved.diagrams.find((diagram) => diagram.id === id)
  const kept = fresh?.diagrams.find((diagram) => diagram.id === id)
  if (mine === undefined || kept === undefined) return mine === kept
  return sameRecord(mine, kept)
}

/**
 * Says that this tab has fallen behind, and holds its version apart: the card goes over the page
 * once, with the words about what happened, and the light says this tab's version is not kept.
 */
export function markStale(name: string, deleted: boolean): void {
  if (stale) return
  stale = true
  const ui = useUi.getState()
  ui.setSaved('unsaved')
  ui.setStaleTab({ name, deleted })
}

/**
 * What a save from another tab is to this one, read from the text the browser's own event carries;
 * `open` is the diagram on this tab's screen. The card goes up only where this tab is holding work
 * the kept save does not have: seeing another tab's version is no reason to put a card over a page
 * that has nothing of its own to lose — and a page whose canvas has not come in yet has nothing of
 * its own either. A tab that draws after this is still caught by the ask before the write, whether
 * this event has arrived or not.
 */
export function foreignSave(raw: string | null, open: { id: string; name: string }): void {
  if (stale || baseline === null || open.id === '') return
  const fresh = parseSaved(raw).saved ?? null
  const verdict = takenOverBy(open.id, fresh, useDiagram.getState().model)
  if (verdict === 'clean') return
  const drawn = useDiagram.getState()
  // An empty canvas before the first draw means "not loaded", not "emptied", so it holds no work.
  if (drawn.putOnScreen !== true && drawn.model.nodes.length === 0) return
  const known = baseline.diagrams.find((diagram) => diagram.id === open.id)
  // A tab with no local edits can defer the warning until its next write.
  if (known === undefined || !carriesWork(known, { ...known, name: open.name, model: drawn.model })) return
  markStale(fresh?.diagrams.find((diagram) => diagram.id === open.id)?.name ?? open.name, verdict === 'deleted')
}

/** Lets go of what this tab knew, for a test that sets up its own. */
export function resetForTests(): void {
  noteLoaded(null)
  stale = false
}

// Every save this page writes is what it knows from then on, wherever in the page it was written from.
watchSaved(noteAuthored)
