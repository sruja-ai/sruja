import { accessReview } from './accessReview.ts'
import { listMyShares, type MyShare } from './share.ts'
import { fetchLinkAccess } from './teamAccess.ts'

export type ReviewedLink = { link: MyShare; roles: ReturnType<typeof accessReview> }

/** Read a fresh inventory, then discard every roster as soon as the exact address has been checked. */
export async function scanAccess(email: string, token: string, current: () => boolean, progress: (done: number, total: number) => void): Promise<ReviewedLink[] | null> {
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
      results[index] = { link, roles: accessReview(reply?.ok ? reply.value : null, email) }
      progress(++done, links.length)
    }
  }
  await Promise.all([read(), read(), read()])
  return current() ? results : null
}
