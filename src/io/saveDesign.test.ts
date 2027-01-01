import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import system from '../../architecture/system.json?raw'
import { requestBackgroundSync } from '../offline/register.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { openPlan, type AccountPlan } from './accountPlans.ts'
import { readDesign, writeDesign } from './offlineDesigns.ts'
import { cachedPlan } from './offlinePlans.ts'
import { readProgress } from './offlineProgress.ts'
import { parseDrawing } from './parseDrawing.ts'
import { progressScope } from './progressJournal.ts'
import { draftRevision } from './proposedChange.ts'
import { restoreRevision, saveDesign } from './saveDesign.ts'

const auth = vi.hoisted(() => ({ current: vi.fn() }))
vi.mock('./firebaseAuth.ts', () => ({ firebaseAuth: () => auth }))
vi.mock('./accountPlans.ts', () => ({ openPlan: vi.fn() }))
vi.mock('./offlineDesigns.ts', () => ({ readDesign: vi.fn(), writeDesign: vi.fn() }))
vi.mock('./offlinePlans.ts', () => ({ cachedPlan: vi.fn() }))
vi.mock('./offlineProgress.ts', () => ({ readProgress: vi.fn() }))
vi.mock('./designSync.ts', () => ({ activeSend: vi.fn() }))
vi.mock('../offline/register.ts', () => ({ requestBackgroundSync: vi.fn() }))

const uid = 'owner'
const info = { id: 'plan', version: 'one', name: 'Sruja', at: 1 }
const items = [{ key: 'rename', item: 'Rename', status: 'Planned' }]

async function example(): Promise<AccountPlan> {
  const parsed = await parseDrawing(system, packRegistry)
  if (!parsed.ok) throw new Error(parsed.errors.join(', '))
  const current = { name: 'Now', model: parsed.model }
  const target = { name: 'Next', model: renamed(current.model) }
  const history = [{
    id: 'first', at: 1, items, current: await draftRevision(current.model), target: await draftRevision(target.model),
  }]
  return { info, bundle: { current, target, history } }
}

function renamed(model: AccountPlan['bundle']['current']['model']) {
  const copy = structuredClone(model)
  copy.nodes[0]!.name += ' renamed'
  return copy
}

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget())
  auth.current.mockReturnValue({ uid })
  vi.mocked(writeDesign).mockResolvedValue(true)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('coalesces local saves, resetting progress only while the drawings differ', async () => {
  const plan = await example()
  const first = await saveDesign(uid, plan, undefined, 'target', renamed(plan.bundle.target.model))
  const changes = first.bundle.history[0]!.items
  expect(changes.length).toBeGreaterThan(0)
  expect(changes.every(item => !item.status)).toBe(true)
  vi.mocked(readDesign).mockResolvedValue(first)
  const undo = await saveDesign(uid, plan, first, 'target', plan.bundle.target.model)
  expect(undo.bundle.history).toHaveLength(2)
  expect(undo.bundle.history[0]!.items).toEqual(items)
  expect(writeDesign).toHaveBeenLastCalledWith(progressScope(uid), info.id, first.token, undo)
  expect(requestBackgroundSync).toHaveBeenCalledTimes(2)
})

it.each([true, false])('rebases a drained save only on its exact acknowledgement (cached %s)', async cached => {
  const plan = await example()
  const edit = await saveDesign(uid, plan, undefined, 'target', renamed(plan.bundle.target.model))
  const saved = { info: { ...info, version: 'two' }, bundle: edit.bundle }
  vi.mocked(cachedPlan).mockResolvedValue(cached ? saved : plan)
  vi.mocked(openPlan).mockResolvedValue(saved)
  const next = await saveDesign(uid, plan, edit, 'current', renamed(plan.bundle.current.model))
  expect(openPlan).toHaveBeenCalledTimes(cached ? 0 : 1)
  expect(next.base).toEqual(saved.info)
  expect(next.bundle.history[1]).toEqual(saved.bundle.history[0])
  expect(writeDesign).toHaveBeenLastCalledWith(progressScope(uid), info.id, undefined, next)
})

it('rejects a drained save when a peer advanced the account', async () => {
  const plan = await example()
  const edit = await saveDesign(uid, plan, undefined, 'target', renamed(plan.bundle.target.model))
  vi.mocked(openPlan).mockResolvedValue(plan)
  await expect(saveDesign(uid, plan, edit, 'current', plan.bundle.current.model)).rejects.toThrow(/revision changed/)
  expect(writeDesign).toHaveBeenCalledOnce()
})

it('blocks pending progress, changed accounts and lost writes without scheduling uploads', async () => {
  const plan = await example()
  const save = () => saveDesign(uid, plan, undefined, 'current', renamed(plan.bundle.current.model))
  vi.mocked(readProgress).mockResolvedValueOnce({
    ...info, token: 'token', base: plan.bundle.history[0]!, items,
  })
  await expect(save()).rejects.toThrow(/progress first/)
  auth.current.mockReturnValueOnce({ uid: 'other' })
  await expect(save()).rejects.toThrow(/Reopen this account/)
  expect(writeDesign).not.toHaveBeenCalled()
  vi.mocked(writeDesign).mockResolvedValueOnce(false)
  await expect(save()).rejects.toThrow(/Another tab/)
  expect(requestBackgroundSync).not.toHaveBeenCalled()
})

it('restores one or both sides with a recovery point and never replays historical progress', async () => {
  const plan = await example()
  expect(() => restoreRevision(uid, plan, 'missing')).toThrow(/no saved drawings/)
  const first = await saveDesign(uid, plan, undefined, 'target', renamed(plan.bundle.target.model))
  const second = await saveDesign(uid, { info, bundle: first.bundle }, undefined, 'current', renamed(plan.bundle.current.model))
  const latest = { info, bundle: second.bundle }
  const full = await restoreRevision(uid, latest, 'first')
  expect(full.restoreId).toBe('first')
  expect(full.bundle.current).toEqual(plan.bundle.current)
  expect(full.bundle.target).toEqual(plan.bundle.target)
  expect(full.bundle.history[0]!.items.every(item => !item.status)).toBe(true)
  expect(full.bundle.revisions?.[0]?.id).toBe(second.bundle.history[0]!.id)
  const pick = { id: plan.bundle.target.model.nodes[0]!.id, kind: 'block', side: 'target' } as const
  const partial = await restoreRevision(uid, latest, 'first', [pick])
  expect(partial.restoreId).toEqual({ source: 'first', side: 'target' })
  expect(partial.bundle.current).toEqual(second.bundle.current)
  expect(partial.bundle.target).toEqual(plan.bundle.target)
  const both = await restoreRevision(uid, latest, 'first', [pick, { ...pick, side: 'current' }])
  expect(both.restoreId).toEqual({ source: 'first', side: 'both' })
  expect(both.bundle.current).toEqual(plan.bundle.current)
  expect(both.bundle.target).toEqual(plan.bundle.target)
})

it('rejects oversized drawings before queueing', async () => {
  const plan = await example()
  const model = renamed(plan.bundle.target.model)
  model.nodes[0]!.name = 'x'.repeat(800_000)
  await expect(saveDesign(uid, plan, undefined, 'target', model)).rejects.toThrow(/700 KB/)
  expect(writeDesign).not.toHaveBeenCalled()
})

it('refuses to restore if the operation would discard the latest recovery point', async () => {
  const plan = await example()
  const first = await saveDesign(uid, plan, undefined, 'target', renamed(plan.bundle.target.model))
  const latest = { info, bundle: first.bundle }
  latest.bundle.target.model.nodes[0]!.name = 'x'.repeat(800_000)
  await expect(restoreRevision(uid, latest, 'first')).rejects.toThrow(/latest drawings preserved/)
  expect(writeDesign).toHaveBeenCalledOnce()
})
