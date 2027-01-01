import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { requestBackgroundSync } from '../offline/register.ts'
import type { AccountPlan } from './accountPlans.ts'
import { drawingDifferences } from './drawingDifferences.ts'
import { firebaseAuth } from './firebaseAuth.ts'
import { writeDesign, type DesignEdit } from './offlineDesigns.ts'
import { readProgress } from './offlineProgress.ts'
import { notifyQueue, progressScope } from './progressJournal.ts'
import { draftRevision } from './proposedChange.ts'
import { targetChanges, itemLabel } from './targetChanges.ts'
import { encodePlan } from './planBundle.ts'

export async function saveDesign(uid: string, plan: AccountPlan, previous: DesignEdit | undefined, side: 'current' | 'target', model: Model) {
  const scope = progressScope(uid)
  const base = previous?.base ?? plan.info
  const id = base.id
  const before = previous?.bundle ?? plan.bundle
  const pair = { current: before.current, target: before.target, [side]: { ...before[side], model } }
  const history = previous ? before.history.slice(1) : before.history
  const current = await draftRevision(pair.current.model)
  const target = await draftRevision(pair.target.model)
  if (current === history[0]!.current && target === history[0]!.target) {
    throw new Error('No diagram changes. To undo a pending edit, discard it instead.')
  }
  const rows = targetChanges(drawingDifferences(
    { model: pair.current.model, packs: packsOfModel(pair.current.model) },
    { model: pair.target.model, packs: packsOfModel(pair.target.model) }, true,
  ))
  const items = rows.map(row => ({ key: row.key, item: itemLabel(row), status: '' }))
  const head = { id: crypto.randomUUID(), at: Date.now(), current, target, items }
  const bundle = { ...pair, history: [head, ...history] }
  await encodePlan(bundle).catch(() => { throw new Error('Check the diagram and plan size. Only supported plans up to 700 KB can sync.') })
  if (await readProgress(scope, id)) throw new Error('Finish syncing implementation progress first.')
  if (firebaseAuth().current()?.uid !== uid || progressScope(uid) !== scope) throw new Error('Reopen this account plan.')
  const edit = { id, base, token: crypto.randomUUID(), bundle }
  if (!await writeDesign(scope, id, previous?.token, edit)) throw new Error('Another tab changed this edit. Reopen the plan before saving.')
  notifyQueue()
  void requestBackgroundSync()
  window.dispatchEvent(new Event('sruja-resume-progress'))
  return edit
}
