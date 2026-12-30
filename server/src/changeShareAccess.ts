import type { AccessOutcome } from './accessRules.ts'
import type { LinkIdentity, ShareStore } from './records.ts'
import type { ShareDb } from './shareDb.ts'
import { fromData, isLive, isSameLink } from './shareDocs.ts'
import { ownershipEpochOf } from './teamsReviewAuth.ts'

type Clear = (link: LinkIdentity, name: string, writtenAt: string) => Promise<void>

export function changeShareAccess(db: ShareDb, clock: () => Date, clear: Clear): ShareStore['changeAccess'] {
  return async (id, link, change) => {
    let writtenRevision: string | undefined
    let transferred = false
    const result = await db.runTransaction<AccessOutcome | 'gone'>(async (tx) => {
      const doc = db.collection('shares').doc(id)
      const kept = await tx.get(doc)
      const data = kept.data?.() ?? {}
      if (!kept.exists || !isSameLink(data, link) || !isLive(data, clock())) return 'gone'
      const current = fromData(id, data)
      // A retry can observe our own commit. Return current bindings, even if a reader has since signed in.
      if (writtenRevision && current.access?.revision === writtenRevision) {
        return { ok: true, ownerUid: current.ownerUid, access: current.access }
      }
      const outcome = change(current)
      if (outcome.ok) {
        // Binding a reader retains the prior revision and must still recheck each account.
        if (outcome.access.revision !== current.access?.revision) writtenRevision = outcome.access.revision
        // An installation is the owner's alone. Ownership changes here and nowhere else, so Slack/Teams grants and pending
        // connects go in the same transaction, and `ownershipEpoch` increments to invalidate any prior Teams grant.
        const ownerChanged = outcome.ownerUid !== current.ownerUid
        if (ownerChanged) transferred = true
        tx.update(doc, {
          ownerUid: outcome.ownerUid,
          access: JSON.stringify(outcome.access),
          ...((ownerChanged || outcome.access.revision !== current.access?.revision) && data.mcpReaders !== undefined
            ? { mcpReaders: db.deleteField } : {}),
          ...(ownerChanged ? {
            slack: db.deleteField,
            slackPending: db.deleteField,
            teams: db.deleteField,
            teamsPending: db.deleteField,
            ownershipEpoch: ownershipEpochOf(data) + 1,
          } : {}),
        })
      }
      return outcome
    }, 'single-read')
    if (transferred && result !== 'gone' && result.ok) {
      await clear(link, `shares/${id}/teamsBindings`, 'boundAt').catch(() => {})
      await clear(link, `shares/${id}/teamsBindPending`, 'at').catch(() => {})
    }
    return result
  }
}
