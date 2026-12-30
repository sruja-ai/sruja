import { removeVersion, saveVersion, trimBackups } from '../io/localVersions.ts'
import type { LocalVersion } from '../io/localVersions.ts'
import { loadSaved, saveSaved } from '../io/storage.ts'
import { treeProblems } from '../io/systems.ts'
import { shapeProblems } from '../io/drawingLimits.ts'
import { parseModel } from '../model/validate.ts'
import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { draftStructureProblem } from './draftStructure.ts'
import { useDiagrams } from './diagrams.ts'
import { takenOverBy } from './staleTab.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

export class RestoreWriteError extends Error {
  constructor() {
    super('Could not save the restored drawing. Your current drawing is unchanged. Free up browser storage and retry, or download the selected version.')
  }
}

function checkCurrent(id: string, base: Model, next: Model, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const ui = useUi.getState()
  if (!ui.timeline || ui.viewOnly || ui.presenting || ui.staleTab || ui.timelineVisits[id] ||
      useDiagrams.getState().id !== id || useDiagram.getState().model !== base) {
    throw new Error('The diagram or your editing access changed. Reopen version history and try again.')
  }
  const saved = loadSaved().saved
  if (!saved?.diagrams.some(d => d.id === id) || takenOverBy(id, saved, base) !== 'clean') {
    throw new Error('This diagram changed in another tab. Check the saved copy before restoring.')
  }
  const problem = draftStructureProblem(base, next)
  if (problem) throw new Error(problem.replace('in a proposal', 'when restoring a version'))
  const linked = new Set<string>()
  for (const d of saved.diagrams) {
    if (d.parent?.diagramId === id) linked.add(d.parent.blockId)
    for (const node of d.model.nodes) {
      if (typeof node.standIn === 'object' && node.standIn.diagram === id) linked.add(node.standIn.block)
    }
  }
  const targets = new Map(next.nodes.map(node => [node.id, node]))
  for (const node of base.nodes) {
    const target = targets.get(node.id)
    if ((linked.has(node.id) || node.opens || node.views?.length) && (target?.type !== node.type || target.name !== node.name)) {
      throw new Error('This version changes a block linked to another diagram. Review the individual changes instead.')
    }
  }
  const diagrams = saved.diagrams.map(d => d.id === id ? { ...d, model: next, savedAt: Date.now() } : d)
  const candidate = { ...saved, open: id, diagrams }
  if (treeProblems(candidate).length) throw new Error('Restoring would break links between diagrams.')
  return candidate
}

/** No mutation until the backup is durable. Recheck the tab and the live draft after every asynchronous step. */
export async function restoreVersion(id: string, base: Model, snapshot: Model, signal?: AbortSignal) {
  checkCurrent(id, base, snapshot, signal)
  await useDiagram.getState().prepare(snapshot)
  const active = packRegistry.activeFor(snapshot.packs)
  if (active.leftOut.length) throw new Error('Load the missing rule packs before restoring.')
  const read = await parseModel(snapshot, active.packs)
  if (!read.ok || read.warnings.length || shapeProblems(snapshot).length) {
    throw new Error('This version cannot be restored without losing information. Your drawing is unchanged.')
  }
  checkCurrent(id, base, snapshot, signal)
  let backup: LocalVersion | undefined
  try {
    backup = (await saveVersion(id, base, 'backup'))[0]
  } catch {
    throw new Error('Could not save a backup in this browser. Nothing was restored. Check available storage.')
  }
  try {
    // Flush uses the last render. Write the exact validated snapshot instead, before publishing success.
    const candidate = checkCurrent(id, base, snapshot, signal)
    const committed = useDiagram.getState().commitDraft(base, snapshot, () => {
      if (!saveSaved(candidate)) throw new RestoreWriteError()
    })
    if (!committed) throw new Error('Could not restore this version. Reopen version history.')
  } catch (error) {
    // Nothing was trimmed when the backup was written, so the only trace of a restore that did not happen is
    // that row. The error being reported is the one to show; a second one here would only hide it.
    if (backup) await removeVersion(id, backup.id).catch(() => undefined)
    throw error
  }
  // The restore happened: keep the newest backups, as many as before. A refusal here leaves one extra, which costs nothing.
  void trimBackups(id).catch(() => undefined)
  useUi.getState().select({ nodes: [], edges: [] })
  useUi.getState().setTimeline(false)
  useUi.getState().toast('info', 'Version restored locally. Your previous drawing is in Version history.')
}
