import { afterEach, expect, it, vi } from 'vitest'
import { listPlans, MissingAccountPlan, openPlan, removePlan } from './accountPlans.ts'
import { askShareServiceFor, WAIT_READ } from './shareRequest.ts'
import { forgetCachedPlan } from './offlinePlans.ts'

const info = vi.hoisted(() => ({ id: '00000000-0000-0000-0000-000000000001', version: 'one', at: 1, name: 'Plan' }))
vi.mock('./firebaseAuth.ts', () => ({ firebaseAuth: () => ({ current: () => ({ uid: 'me' }), idToken: async () => 'token' }) }))
vi.mock('./shareRequest.ts', () => ({
  askShareServiceFor: vi.fn(), sharingOn: () => true, shareServiceAddress: () => 'local', WAIT_READ: 100, WAIT_SEND: 200,
}))
vi.mock('./offlinePlans.ts', () => ({ cachedPlans: async () => [info], forgetCachedPlan: vi.fn(async () => {}) }))

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks() })

it('evicts a cached plan only on a definitive missing-plan reply', async () => {
  const send = vi.mocked(askShareServiceFor)
  for (const body of ['<html>Not found</html>', '{"error":"unknown"}']) {
    send.mockResolvedValueOnce(new Response(body, { status: 404 }))
    await expect(openPlan('me', info.id)).rejects.toThrow(/Could not sync/)
  }
  send.mockResolvedValueOnce(Response.json({ error: 'none' }, { status: 404 }))
  await expect(listPlans('me')).rejects.toThrow(/Could not sync/)
  expect(forgetCachedPlan).not.toHaveBeenCalled()
  send.mockResolvedValueOnce(Response.json({ error: 'none' }, { status: 404 }))
  await expect(openPlan('me', info.id)).rejects.toBeInstanceOf(MissingAccountPlan)
  expect(forgetCachedPlan).toHaveBeenCalledTimes(1)
})

it('releases reads and writes when headers arrive without a body', async () => {
  vi.useFakeTimers()
  const send = vi.mocked(askShareServiceFor)
  for (const operation of [() => openPlan('me', info.id), () => removePlan('me', info)]) {
    const cancel = vi.fn()
    send.mockResolvedValueOnce(new Response(new ReadableStream({ cancel })))
    const check = expect(operation()).rejects.toThrow(/timed out/)
    await vi.advanceTimersByTimeAsync(WAIT_READ)
    await check
    expect(cancel).toHaveBeenCalledOnce()
  }
  expect(forgetCachedPlan).not.toHaveBeenCalled()
  send.mockResolvedValueOnce(Response.json({ plans: [info] }))
  await expect(listPlans('me')).resolves.toEqual([info])
})
