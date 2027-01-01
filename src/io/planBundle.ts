import { isJsonValue, isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { sameValue } from './designDiff.ts'
import { shapeProblems } from './drawingLimits.ts'
import { parseDrawingValue } from './parseDrawing.ts'
import { draftRevision } from './proposedChange.ts'
import { validPlans, type PlanSnapshot } from './targetHistory.ts'

type PlanDrawing = { name: string; model: Model }
export type PlanBundle = { current: PlanDrawing; target: PlanDrawing; history: PlanSnapshot[] }

export const maxPlanBytes = 700_000

function only(value: object, keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key))
}

async function drawing(value: unknown): Promise<PlanDrawing> {
  if (!isRecord(value) || !only(value, ['name', 'model']) || typeof value.name !== 'string' || !value.name.trim()
    || !isRecord(value.model) || !Array.isArray(value.model.nodes) || 'diagrams' in value.model
    || shapeProblems(value.model).length || shapeProblems(value.name).length) throw new Error('Invalid plan diagram.')
  const result = await parseDrawingValue(value.model, packRegistry, { keepExtraBlockTypes: true })
  if (!result.ok || result.leftOut.length || result.warnings.length || !sameValue(result.model, value.model)) {
    throw new Error('Cannot read this plan without changing a diagram.')
  }
  // The diagram reader rebuilds objects in its own key order. Revision hashes need the original order.
  return { name: value.name, model: value.model as Model }
}

/** Read both diagrams and their history together. A plan contains no Library or sign-in state. */
export async function decodePlan(text: string): Promise<PlanBundle> {
  if (text.length > maxPlanBytes || new TextEncoder().encode(text).length > maxPlanBytes) throw new Error('Plan is too large.')
  const value: unknown = JSON.parse(text)
  if (!isRecord(value) || value.version !== 1 || !only(value, ['version', 'current', 'target', 'history'])
    || !isJsonValue(value) || !validPlans(value.history) || shapeProblems(value.history).length) throw new Error('Invalid plan.')
  const { history } = value
  const head = history[0]
  if (!head || new Set(history.map(entry => entry.id)).size !== history.length ||
    history.some(entry => !only(entry, ['id', 'at', 'current', 'target', 'items']) ||
      entry.items.some(item => !only(item, ['key', 'item', 'status'])))) throw new Error('Invalid plan history.')
  const [current, target] = await Promise.all([drawing(value.current), drawing(value.target)])
  if (head.current !== await draftRevision(current.model) || head.target !== await draftRevision(target.model)) {
    throw new Error('Save progress for these diagram revisions first.')
  }
  return { current, target, history }
}

/** Check the exact bytes the other device will read before sending them. */
export async function encodePlan({ current, target, history }: PlanBundle): Promise<string> {
  const text = JSON.stringify({
    version: 1, current: { name: current.name, model: current.model }, target: { name: target.name, model: target.model }, history,
  })
  await decodePlan(text)
  return text
}
