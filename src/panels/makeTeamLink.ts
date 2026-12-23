import type { Audience } from '../io/linkAccess.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { newShareId, sendTeamShare, shareRefusalReason } from '../io/share.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { whileSharing } from '../state/diagramLink.ts'
import { setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'

/**
 * Makes a team link for a diagram and remembers it under that diagram's id, whichever diagram is open by the time
 * the service answers. Returns the link's id, version and expiry, or what to tell the person when it was not made.
 * Nothing is sent when the account changes before the request.
 */
export async function makeTeamLink(
  what: { audience?: Audience; diagramId: string; diagramJson: string; title: string; days: 30 | 90 | 365 },
  storage: StorageLike = pageStorage(),
): Promise<{ ok: true; id: string; version: number; expiresAt: string } | { ok: false; trouble: string }> {
  return whileSharing(what.diagramId, async () => {
    const uid = firebaseAuth().current()?.uid
    let token: string | null
    try {
      token = await firebaseAuth().idToken(true)
    } catch {
      // A forced refresh asks the network, and rejects when it cannot be reached.
      return { ok: false, trouble: 'Your sign-in could not be checked, so no link was made. Check the connection, then try again.' }
    }
    if (firebaseAuth().current()?.uid !== uid) return { ok: false, trouble: 'Your account changed, so no link was made.' }
    if (!token) return { ok: false, trouble: 'Sign in with a Google Workspace account to make a team link.' }
    const id = newShareId()
    // A first make has seen no version, so it names none, and carries no note yet.
    const made = await sendTeamShare(id, { audience: what.audience, title: what.title, days: what.days, diagram: JSON.parse(what.diagramJson), note: '', summary: '', lastSeen: null }, token)
    if (!made.ok) return { ok: false, trouble: made.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : shareRefusalReason(made.reason === 'publish-access' ? 'word' : made.reason, 'link') }
    // Remembered with what went out, so the next change publishes as an update on it.
    const version = made.value.version ?? 1
    setTeamLinkRecord(id, { version, note: '', summary: '', diagramJson: what.diagramJson, publishedAt: made.value.publishedAt ?? new Date().toISOString(), title: what.title, days: what.days, publisherUid: uid }, storage)
    setOrigin(what.diagramId, { share: id, version }, storage)
    return { ok: true, id, version, expiresAt: made.value.expiresAt }
  })
}
