import { mayRead, mayReadAddress, ownerAddress } from './accessRules.ts'
import type { ShareRecord } from './records.ts'
import type { ShareDb, ShareTransaction } from './shareDb.ts'
import { belongsTo, isLive, readJson } from './shareDocs.ts'
import { readStoredTeamsBinding, type StoredTeamsBinding } from './teamsReviewAuth.ts'
import { normalizeTeamsEmail } from './teamsReviewRules.ts'

export type ReviewerBindings = Map<string, StoredTeamsBinding | null>

export function currentBinding(link: ShareRecord, uid: string, data: Record<string, unknown>) {
  const install = link.teams
  if (!install || install.state !== 'active' || !belongsTo(link, data.linkMadeAt, data.boundAt)) return
  const binding = readStoredTeamsBinding(readJson(data.binding))
  if (!binding || binding.revokedAt !== undefined || binding.srujaUid !== uid ||
      binding.tenantId !== install.tenantId.toLowerCase() || binding.installationId !== install.installationId ||
      binding.installationGeneration !== install.installationGeneration) return
  return binding
}

// Use the same snapshot for all reviewers on a page. A second account claiming an address
// makes it ambiguous even if one of the two has since lost access.
export async function reviewerBindings(db: ShareDb, tx: ShareTransaction, link: ShareRecord, now: Date): Promise<ReviewerBindings> {
  const result: ReviewerBindings = new Map()
  const install = link.teams
  if (!install || install.state !== 'active') return result
  const rows = await tx.get(db.collection(`shares/${link.id}/teamsBindings`).select('binding', 'linkMadeAt', 'boundAt', 'expiresAt'))
  for (const row of rows.docs) {
    const data = row.data()
    const binding = currentBinding(link, row.id, data)
    if (!binding || !isLive(data, now)) continue
    const email = binding.srujaEmail
    result.set(email, result.has(email) ? null : binding)
  }
  return result
}

export function reviewerBinding(link: ShareRecord, reviewer: { email: string; uid?: string }, bindings?: ReviewerBindings) {
  const email = normalizeTeamsEmail(reviewer.email)
  const binding = bindings?.get(email)
  if (!binding || !mayReadAddress(link, email) || !mayRead(link, binding.srujaUid)) return
  if (reviewer.uid !== undefined && reviewer.uid !== binding.srujaUid) return
  const access = link.access
  if (access) {
    if (ownerAddress(access) === email && link.ownerUid !== binding.srujaUid) return
    if ([...access.readers, ...access.publishers].some((entry) =>
      entry.email === email && entry.uid !== undefined && entry.uid !== binding.srujaUid)) return
  }
  return binding
}
