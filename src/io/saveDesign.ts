import { planRestore, type Selection } from './selectiveRestore.ts'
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
import { encodePlan, retainRevisions, type PlanBundle } from './planBundle.ts'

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
  const before = previous?.bundle ?? plan.bundle
  return queuePair(uid, plan, previous, {
    current: before.current, target: before.target, [side]: { ...before[side], model },
  }, scope)
}

/** Resolve the selection against the pinned account plan. Never replay old progress. */
export function restoreRevision(uid: string, plan: AccountPlan, revisionId: string, selection?: readonly Selection[]) {
  const source = plan.bundle.revisions?.find(row => row.id === revisionId)
  if (!source) throw new Error('This revision has no saved drawings. Reopen plan history.')
  if (selection) {
    const { pair } = planRestore(plan.bundle, source, selection)
    const sides = new Set(selection.map(change => change.side))
    const side = sides.size === 2 ? 'both' : selection[0]!.side
    return queuePair(uid, plan, undefined, pair, progressScope(uid), { source: revisionId, side })
  }
  return queuePair(uid, plan, undefined, { current: source.current, target: source.target }, progressScope(uid), revisionId)
}

async function queuePair(uid: string, plan: AccountPlan, previous: DesignEdit | undefined,
  pair: Pick<PlanBundle, 'current' | 'target'>, scope: string, restoreId?: DesignEdit['restoreId']): Promise<DesignEdit> {
  const base = previous?.base ?? plan.info
  const id = base.id
  const history = previous ? previous.bundle.history.slice(1) : plan.bundle.history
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
  // Repeated local saves coalesce. Only account revisions become recovery points.
  const next = { ...pair, history: [head, ...history] }
  const bundle = previous
    ? retainRevisions({ ...next, revisions: previous.bundle.revisions })
    : retainRevisions(next, plan.bundle)
  if (restoreId && !bundle.revisions?.some(row => row.id === history[0]!.id)) {
    throw new Error('Restore would exceed 700 KB with the latest drawings preserved. Download the earlier drawings instead.')
  }
  await encodePlan(bundle).catch(() => {
    if (typeof restoreId === 'object') throw new Error('This selection cannot be saved on its own. Check for missing dependencies or restore both drawings.')
    throw new Error('Check the diagram and plan size. Only supported plans up to 700 KB can sync.')
  })
  if (await readProgress(scope, id)) throw new Error('Finish syncing implementation progress first.')
  if (firebaseAuth().current()?.uid !== uid || progressScope(uid) !== scope) throw new Error('Reopen this account plan.')
  const edit = { id, base, token: crypto.randomUUID(), bundle, restoreId }
  if (!await writeDesign(scope, id, previous?.token, edit)) throw new Error('Another tab changed this edit. Reopen the plan before saving.')
  notifyQueue()
  void requestBackgroundSync()
  window.dispatchEvent(new Event('sruja-resume-progress'))
  return edit
}
