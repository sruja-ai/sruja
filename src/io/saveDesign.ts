import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { requestBackgroundSync } from '../offline/register.ts'
import { activeSend } from './designSync.ts'
import { cachedPlan } from './offlinePlans.ts'
import { openPlan, type AccountPlan } from './accountPlans.ts'
import { drawingDifferences } from './drawingDifferences.ts'
import { firebaseAuth } from './firebaseAuth.ts'
import { readDesign, writeDesign, type DesignEdit } from './offlineDesigns.ts'
import { readProgress } from './offlineProgress.ts'
import { notifyQueue, progressScope } from './progressJournal.ts'
import { draftRevision } from './proposedChange.ts'
import { targetChanges, itemLabel } from './targetChanges.ts'
import { encodePlan } from './planBundle.ts'

export async function saveDesign(uid: string, plan: AccountPlan, previous: DesignEdit | undefined, side: 'current' | 'target', model: Model): Promise<DesignEdit> {
  const scope = progressScope(uid)
  // A save already travelling to the account when editing began may have
  // finished. Continue only from the exact revision this editor started on.
  if (previous) {
    await activeSend(scope, previous.id)
    if (!await readDesign(scope, previous.id)) {
      const matches = (value: AccountPlan | undefined) => {
        const head = value?.bundle.history[0]
        const edited = previous.bundle.history[0]!
        return head && head.id === edited.id && head.current === edited.current && head.target === edited.target
      }
      const cached = await cachedPlan(scope, previous.id)
      const saved = cached && matches(cached) ? cached : await openPlan(uid, previous.id)
      if (!matches(saved)) throw new Error('The account revision changed. Download your edits before reopening.')
      return saveDesign(uid, saved, undefined, side, model)
    }
  }
  const base = previous?.base ?? plan.info
  const id = base.id
  const before = previous?.bundle ?? plan.bundle
  const pair = { current: before.current, target: before.target, [side]: { ...before[side], model } }
  const history = previous ? before.history.slice(1) : before.history
  const current = await draftRevision(pair.current.model)
  const target = await draftRevision(pair.target.model)
  // A reversal is durable too. If an earlier upload lost its reply the
  // normal revision check protects that newer account copy from replacement.
  const reverted = current === history[0]!.current && target === history[0]!.target
  const rows = targetChanges(drawingDifferences(
    { model: pair.current.model, packs: packsOfModel(pair.current.model) },
    { model: pair.target.model, packs: packsOfModel(pair.target.model) }, true,
  ))
  const items = reverted ? history[0]!.items : rows.map(row => ({ key: row.key, item: itemLabel(row), status: '' }))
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
