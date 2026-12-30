import { pageStorage } from '../io/storage.ts'
import { shareServiceAddress } from '../io/shareRequest.ts'
import { mcpServiceAddress } from './serviceAddress.ts'
import { approvedRedirect, type Approval } from './request.ts'
import type { ChangeReview } from './changeReview.ts'
import { validChange, validDraft, type HostedDraft } from '../io/hostedDraft.ts'

const storageKey = 'sruja-mcp-temporary'
type Session = { key: string; until: number }

function valid(value: Partial<Session>): value is Session {
  return typeof value.key === 'string' && /^[\w-]{43}$/.test(value.key)
    && typeof value.until === 'number' && value.until > Date.now()
}

export function activeTemporarySession(): Session | null {
  try {
    const session = JSON.parse(pageStorage().getItem(storageKey) ?? 'null')
    if (session && valid(session)) return session
    pageStorage().removeItem(storageKey)
  } catch { /* No persistent storage. The temporary session cannot be started. */ }
  return null
}

async function post(path: string, body: object) {
  const result = await fetch(shareServiceAddress() + '/mcp/temporary' + path, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000),
  })
  if (!result.ok) throw new Error('Session unavailable')
  return result.json()
}

export async function temporaryStatus(key: string) {
  const { status } = await post('/status', { key })
  if (status !== 'pending' && status !== 'connected' && status !== 'expired') throw new Error('Unknown session status')
  // Another tab may have already replaced this session.
  if (status === 'expired' && activeTemporarySession()?.key === key) pageStorage().removeItem(storageKey)
  return status as 'pending' | 'connected' | 'expired'
}

export async function startTemporarySession(approval: Approval, proof: string, permissions?: { checkout: boolean; shipping: boolean; drafts: boolean }) {
  if (activeTemporarySession()) throw new Error('Session active')
  const result = await post(permissions ? '/sample' : '', { request: approval.request, proof, permissions })
  const url = approvedRedirect(approval, result.redirect, new URL(mcpServiceAddress()).origin)
  if (!url || !valid(result) || activeTemporarySession()) throw new Error('Invalid session')
  pageStorage().setItem(storageKey, JSON.stringify({ key: result.key, until: result.until }))
  return url
}

export async function stopTemporarySession(expectedKey?: string) {
  const session = activeTemporarySession()
  if (expectedKey && session && expectedKey !== session.key) throw new Error('Session changed')
  if (session) {
    await post('/stop', { key: session.key })
    if (activeTemporarySession()?.key === session.key) pageStorage().removeItem(storageKey)
  }
}

export async function temporaryPreview(id: string): Promise<HostedDraft | ChangeReview> {
  const session = activeTemporarySession()
  if (!session) throw new Error('No temporary session')
  const { draft, change, base, name, version } = await post('/open', { id, key: session.key })
  if (activeTemporarySession()?.key !== session.key) throw new Error('Session changed')
  if (validChange(change) && typeof name === 'string' && version === 1) return { change, base, name, version }
  if (!validDraft(draft)) throw new Error('Invalid draft')
  return draft
}
