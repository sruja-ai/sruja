import { isRecord } from '../model/guards.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, WAIT_ASK } from './shareRequest.ts'
import { accessReview } from './accessReview.ts'
import { listMyShares } from './ownedShares.ts'
import type { MyShare } from './share.ts'
import { fetchLinkAccess } from './teamAccess.ts'

export type ReviewedLink = { link: MyShare; roles: ReturnType<typeof accessReview>; versions?: number[] | null }

async function reviewVersions(id: string, token: string, email: string): Promise<number[] | null> {
  const response = await askShareServiceFor(sharePath(id) + '/review?view=assignments', {
    method: 'GET', headers: { Authorization: 'Bearer ' + token },
  }, WAIT_ASK)
  if (typeof response === 'string' || !response.ok) return null
  const body: unknown = await response.json()
  if (!isRecord(body) || !Array.isArray(body.assignments)) return null
  const query = email.trim().toLowerCase()
  const versions = new Set<number>()
  for (const item of body.assignments) {
    if (!isRecord(item) || typeof item.email !== 'string' || !item.email.trim() ||
      typeof item.version !== 'number' || !Number.isSafeInteger(item.version) || item.version < 1) return null
    if (item.email.trim().toLowerCase() === query) versions.add(item.version)
  }
  return [...versions].sort((a, b) => b - a)
}

/** Read a fresh inventory, then discard every roster as soon as the exact address has been checked. */
export async function scanAccess(email: string, token: string, current: () => boolean, progress: (done: number, total: number) => void, includeReviews = false): Promise<ReviewedLink[] | null> {
  if (!current() || !email.trim()) return null
  const mine = await listMyShares(token)
  if (!current() || !mine.ok) return null
  const links = mine.value.filter(link => link.mode === 'team')
  const results: ReviewedLink[] = []
  let next = 0
  let done = 0
  progress(0, links.length)
  async function read() {
    while (current() && next < links.length) {
      const index = next++
      const link = links[index]!
      const reply = await fetchLinkAccess(link.id, token).catch(() => null)
      if (!current()) return
      const roles = accessReview(reply?.ok ? reply.value : null, email)
      const versions = includeReviews && roles ? await reviewVersions(link.id, token, email).catch(() => null) : undefined
      if (!current()) return
      results[index] = { link, roles, ...(versions !== undefined && { versions }) }
      progress(++done, links.length)
    }
  }
  await Promise.all([read(), read(), read()])
  return current() ? results : null
}
