import { isJsonValue, isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { sameValue } from './designDiff.ts'
import { shapeProblems } from './drawingLimits.ts'
import { parseDrawingValue } from './parseDrawing.ts'
import { draftRevision } from './proposedChange.ts'
import { validPlans, type PlanSnapshot } from './targetHistory.ts'

type PlanDrawing = { name: string; model: Model }
type DiagramPair = { current: PlanDrawing; target: PlanDrawing }
type SavedPair = DiagramPair & { id: string }
export type PlanBundle = DiagramPair & { history: PlanSnapshot[]; revisions?: SavedPair[] }

export const maxPlanBytes = 700_000
const maxPairs = 5
const byteLength = (text: string) => new TextEncoder().encode(text).length
const pairKey = (entry: PlanSnapshot) => entry.current + ':' + entry.target

const drawingFields = ({ name, model }: PlanDrawing) => ({ name, model })

function planText({ current, target, history, revisions }: PlanBundle) {
  return JSON.stringify({
    version: revisions ? 2 : 1,
    current: drawingFields(current), target: drawingFields(target),
    history, revisions,
  })
}

/** At a drawing change, take recovery copies from the plan being replaced.
 * On progress saves, trim existing copies only. History itself is never pruned. */
export function retainRevisions(next: PlanBundle, previous?: PlanBundle): PlanBundle {
  const { current, target, history } = next
  const plan = { current, target, history }
  const candidates = new Map((previous ?? next).revisions?.map(pair => [pair.id, pair]))
  const before = previous?.history[0]
  if (previous && before) {
    candidates.set(before.id, { id: before.id, current: drawingFields(previous.current), target: drawingFields(previous.target) })
  }
  if (!history[0] || !candidates.size) return plan
  const revisions: SavedPair[] = []
  const seen = new Set([pairKey(history[0])])
  let remaining = maxPlanBytes - byteLength(planText({ ...plan, revisions }))
  for (const entry of history.slice(1)) {
    const pair = candidates.get(entry.id)
    if (!pair || seen.has(pairKey(entry))) continue
    const bytes = byteLength(JSON.stringify(pair)) + (revisions.length ? 1 : 0)
    if (bytes > remaining) continue
    revisions.push(pair)
    remaining -= bytes
    seen.add(pairKey(entry))
    if (revisions.length === maxPairs) break
  }
  return revisions.length ? { ...plan, revisions } : plan
}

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

async function readPair(value: Record<string, unknown>, entry: PlanSnapshot): Promise<DiagramPair> {
  const [current, target] = await Promise.all([drawing(value.current), drawing(value.target)])
  if (entry.current !== await draftRevision(current.model) || entry.target !== await draftRevision(target.model)) {
    throw new Error('Save progress for these diagram revisions first.')
  }
  return { current, target }
}

/** Read both diagrams and their history together. A plan contains no Library or sign-in state. */
export async function decodePlan(text: string): Promise<PlanBundle> {
  if (text.length > maxPlanBytes || byteLength(text) > maxPlanBytes) throw new Error('Plan is too large.')
  const value: unknown = JSON.parse(text)
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2)
    || !only(value, ['version', 'current', 'target', 'history', 'revisions'])
    || (value.version === 1 && 'revisions' in value)
    || !isJsonValue(value) || !validPlans(value.history) || shapeProblems(value.history).length) throw new Error('Invalid plan.')
  const { history } = value
  const head = history[0]
  if (!head || new Set(history.map(entry => entry.id)).size !== history.length ||
    history.some(entry => !only(entry, ['id', 'at', 'current', 'target', 'items']) ||
      entry.items.some(item => !only(item, ['key', 'item', 'status'])))) throw new Error('Invalid plan history.')
  const plan = { ...await readPair(value, head), history }
  if (value.version === 1) return plan
  if (!Array.isArray(value.revisions) || !value.revisions.length || value.revisions.length > maxPairs) {
    throw new Error('Invalid plan revisions.')
  }
  const revisions: SavedPair[] = []
  const seen = new Set([pairKey(head)])
  for (const pair of value.revisions) {
    if (!isRecord(pair) || !only(pair, ['id', 'current', 'target'])) throw new Error('Invalid plan revision.')
    const entry = history.find(row => row.id === pair.id)
    if (!entry || seen.has(pairKey(entry))) throw new Error('Invalid plan revision.')
    seen.add(pairKey(entry))
    revisions.push({ id: entry.id, ...await readPair(pair, entry) })
  }
  return { ...plan, revisions }
}

/** Check the exact bytes the other device will read before sending them. */
export async function encodePlan(bundle: PlanBundle): Promise<string> {
  const text = planText(bundle)
  await decodePlan(text)
  return text
}
