import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import {
  InvalidAccountPlan, listPlans, openPlan, removePlan, StaleAccountPlan, syncPlan, updatePlan,
} from './accountPlans.ts'
import { cachedPlans, forgetCachedPlan, refreshCachedPlan } from './offlinePlans.ts'
import { type PlanBundle, encodePlan } from './planBundle.ts'
import { progressScope } from './progressJournal.ts'
import { draftRevision } from './proposedChange.ts'
import { askShareServiceFor, sharingOn } from './shareRequest.ts'

const auth = vi.hoisted(() => ({ current: vi.fn(), idToken: vi.fn() }))
vi.mock('./firebaseAuth.ts', () => ({ firebaseAuth: () => auth }))
vi.mock('./shareRequest.ts', () => ({
  askShareServiceFor: vi.fn(), sharingOn: vi.fn(), shareServiceAddress: () => 'local', WAIT_READ: 100, WAIT_SEND: 200,
}))
vi.mock('./offlinePlans.ts', () => ({ cachedPlans: vi.fn(), forgetCachedPlan: vi.fn(), refreshCachedPlan: vi.fn() }))

const uid = 'owner'
const info = { id: crypto.randomUUID(), at: 1, version: 'one', name: 'Plan' }
const next = { ...info, version: 'two' }
const send = vi.mocked(askShareServiceFor)
async function bundle(): Promise<PlanBundle> {
  const drawing = { name: 'Diagram', model: emptyModel() }
  const hash = await draftRevision(drawing.model)
  return { current: drawing, target: drawing, history: [{ id: 'base', at: 1, current: hash, target: hash, items: [] }] }
}

beforeEach(() => {
  auth.current.mockReturnValue({ uid })
  auth.idToken.mockResolvedValue('token')
  vi.mocked(sharingOn).mockReturnValue(true)
  vi.mocked(cachedPlans).mockResolvedValue([info])
  vi.mocked(forgetCachedPlan).mockResolvedValue(undefined)
  vi.mocked(refreshCachedPlan).mockResolvedValue(true)
})
afterEach(() => { vi.resetAllMocks() })

it('never sends credentials to a disabled service, a malformed plan path or a switched account', async () => {
  vi.mocked(sharingOn).mockReturnValueOnce(false)
  await expect(listPlans(uid)).rejects.toThrow(/could not be read/)
  await expect(openPlan(uid, '../other')).rejects.toThrow(/could not be read/)
  auth.idToken.mockRejectedValueOnce(new Error('expired'))
  await expect(listPlans(uid)).rejects.toThrow(/Sign in again/)
  auth.current.mockReturnValueOnce({ uid }).mockReturnValueOnce(null)
  await expect(listPlans(uid)).rejects.toThrow(/account changed/)
  expect(send).not.toHaveBeenCalled()
})

it('distinguishes quota, sign-in, conflicting versions, rate limiting and connection errors', async () => {
  send.mockResolvedValueOnce('no-answer')
  await expect(listPlans(uid)).rejects.toThrow(/No reply/)
  for (const status of [401, 403]) {
    send.mockResolvedValueOnce(new Response(null, { status }))
    await expect(listPlans(uid)).rejects.toThrow(/Sign in again/)
  }
  send.mockResolvedValueOnce(new Response(null, { status: 429 }))
  await expect(listPlans(uid)).rejects.toThrow(/Wait a minute/)
  send.mockResolvedValueOnce(Response.json({ error: 'full' }, { status: 409 }))
  await expect(syncPlan(uid, await bundle())).rejects.toThrow(/limit reached/)
  send.mockResolvedValueOnce(new Response(null, { status: 409 }))
  await expect(removePlan(uid, info)).rejects.toBeInstanceOf(StaleAccountPlan)
  expect(forgetCachedPlan).not.toHaveBeenCalled()
})

it('validates all plan summaries and lists the most recent first', async () => {
  for (const patch of [{ id: null }, { id: 'bad' }, { version: '' }, { version: 1 }, { name: 1 }, { at: null }]) {
    send.mockResolvedValueOnce(Response.json({ plans: [{ ...info, ...patch }] }))
    await expect(listPlans(uid)).rejects.toThrow(/could not be read/)
  }
  send.mockResolvedValueOnce(Response.json({ plans: {} }))
  await expect(listPlans(uid)).rejects.toThrow(/could not be read/)
  const newer = { ...info, id: crypto.randomUUID(), at: 2 }
  send.mockResolvedValueOnce(Response.json({ plans: [info, newer] }))
  await expect(listPlans(uid)).resolves.toEqual([newer, info])
})

it('rejects mismatched or corrupted downloads before refreshing the cache', async () => {
  for (const value of [info, { ...info, id: crypto.randomUUID(), text: 'wrong' }]) {
    send.mockResolvedValueOnce(Response.json(value))
    await expect(openPlan(uid, info.id)).rejects.toThrow(/could not be read/)
  }
  send.mockResolvedValueOnce(Response.json({ ...next, text: 'broken' }))
  await expect(openPlan(uid, info.id)).rejects.toBeInstanceOf(InvalidAccountPlan)
  expect(refreshCachedPlan).not.toHaveBeenCalled()
})

it('refreshes only existing stale copies and can open even if the cache is unavailable', async () => {
  const drawing = await bundle()
  const text = await encodePlan(drawing)
  vi.mocked(cachedPlans).mockRejectedValueOnce(new Error('unavailable'))
  vi.mocked(refreshCachedPlan).mockRejectedValueOnce(new Error('full'))
  for (const meta of [next, info, next]) {
    send.mockResolvedValueOnce(Response.json({ ...meta, text }))
    await expect(openPlan(uid, info.id)).resolves.toEqual({ info: meta, bundle: drawing })
  }
  expect(refreshCachedPlan).toHaveBeenCalledOnce()
  expect(refreshCachedPlan).toHaveBeenCalledWith(progressScope(uid), { info: next, bundle: drawing }, info.version)
})

it('pinned updates reject stale selections and upload only after checking the selected version', async () => {
  const previous = await bundle()
  const text = await encodePlan(previous)
  const local = { ...previous, history: [{ ...previous.history[0]!, id: 'local' }, ...previous.history] }
  send.mockResolvedValueOnce(Response.json({ ...next, text }))
  await expect(updatePlan(uid, local, info)).rejects.toThrow(/Another device/)
  expect(send).toHaveBeenCalledOnce()
  send.mockResolvedValueOnce(Response.json({ ...info, text })).mockResolvedValueOnce(Response.json(next))
  await expect(updatePlan(uid, local, info)).resolves.toEqual({ info: next, bundle: local })
  expect(send).toHaveBeenLastCalledWith('/plans/' + info.id, expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ name: 'Diagram → Diagram', text: await encodePlan(local), version: 'one' }),
  }), 200)
  expect(refreshCachedPlan).toHaveBeenLastCalledWith(progressScope(uid), { info: next, bundle: local }, info.version)
})

it('rejects invalid uploads and ambiguous acknowledgements', async () => {
  const drawing = await bundle()
  await expect(syncPlan(uid, { ...drawing, history: [] }, info)).rejects.toBeInstanceOf(InvalidAccountPlan)
  expect(send).not.toHaveBeenCalled()
  for (const meta of [info, { ...next, id: crypto.randomUUID() }]) {
    send.mockResolvedValueOnce(Response.json(meta))
    await expect(syncPlan(uid, drawing, info)).rejects.toThrow(/could not be read/)
  }
  expect(refreshCachedPlan).not.toHaveBeenCalled()
})

it('requires an explicit deletion confirmation and flags failure to remove the local copy', async () => {
  send.mockResolvedValueOnce(Response.json({ ok: false }))
  await expect(removePlan(uid, info)).rejects.toThrow(/could not be read/)
  expect(forgetCachedPlan).not.toHaveBeenCalled()
  vi.mocked(forgetCachedPlan).mockRejectedValueOnce(new Error('blocked'))
  send.mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(Response.json({ ok: true }))
  await expect(removePlan(uid, info)).resolves.toContain('remaining offline copy')
  await expect(removePlan(uid, info)).resolves.toBeUndefined()
  expect(forgetCachedPlan).toHaveBeenCalledWith(progressScope(uid), info.id)
})
