import type { MyShare } from './share.ts'
import { sharePath } from './shareProtocol.ts'
import { WAIT_ASK, WAIT_READ, askShareServiceFor, readRefusal, type Reply } from './shareRequest.ts'

/** The shares this Firebase user made, on any device. Live ones only; list fields, never a diagram body. */
export async function listMyShares(idToken: string): Promise<Reply<MyShare[]>> {
  const response = await askShareServiceFor('/me/shares', { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const body = (await response.json().catch(() => null)) as { shares?: MyShare[] } | null
  return Array.isArray(body?.shares) ? { ok: true, value: body.shares } : { ok: false, reason: 'bad-answer' }
}

export async function endTeamShare(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(sharePath(id), { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response), status: response.status }
}

/** Stops an owned share by Firebase identity, without its word. */
export async function endOwnedShare(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(sharePath(id), { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response) }
}
