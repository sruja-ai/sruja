import type { Audience } from '../io/linkAccess.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { fetchTeamShare, newShareId, sendTeamShare, shareRefusalReason } from '../io/share.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { changeLinkAccess } from '../io/teamAccess.ts'
import { whileSharing } from '../state/diagramLink.ts'
import { setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'

type NewLink = { audience?: Audience; diagramId: string; diagramJson: string; title: string; days: 30 | 90 | 365 }
type MadeLink = { ok: true; id: string; version: number; expiresAt: string } | { ok: false; trouble: string }

const ACCOUNT_CHANGED = { ok: false, trouble: 'Your account changed, so no link was made.' } as const
const UNCONFIRMED = { ok: false, trouble: 'We couldn’t confirm whether the link was made. Try again to finish it, or look for it in My links in the Library.' } as const

/** Links asked for in this page whose answer was lost, by account and diagram. The service may hold them. */
const unconfirmedLinks = new Map<string, string>()

/** Whether a refusal leaves open that the service made or changed the link. */
const isUnconfirmed = (reason: string): boolean => reason === 'no-answer' || reason === 'bad-answer' || reason === 'unknown'

/**
 * Brings a link from an earlier try, if the service has it, to the audience asked for now, before anything new goes into
 * it. Returns the version the next publish stands on, null where there is no such link, or `'unknown'`.
 */
async function resumeLink(id: string, audience: Audience, token: string, isCurrent: () => boolean): Promise<number | null | 'unknown'> {
  const kept = await fetchTeamShare(id, token)
  if (!kept.ok) return kept.reason === 'none' ? null : 'unknown'
  if (!isCurrent()) return 'unknown'
  const set = await changeLinkAccess(id, { action: 'set-audience', audience }, token)
  return set.ok ? kept.value.version ?? 1 : 'unknown'
}

/**
 * Makes a team link for a diagram and remembers it under that diagram's id, whichever diagram is open by the time
 * the service answers. Returns the link's id, version and expiry, or what to tell the person when it was not made.
 * Nothing is sent when the account changes before the request. Where the answer is lost, the next try finishes the same
 * link, so that no other link is left open to people who were not chosen.
 */
export async function makeTeamLink(what: NewLink, storage: StorageLike = pageStorage()): Promise<MadeLink> {
  return whileSharing(what.diagramId, async () => {
    const uid = firebaseAuth().current()?.uid
    const isCurrent = () => firebaseAuth().current()?.uid === uid
    let token: string | null
    try {
      token = await firebaseAuth().idToken(true)
    } catch {
      // A forced refresh asks the network, and rejects when it cannot be reached.
      return { ok: false, trouble: 'Your sign-in could not be checked, so no link was made. Check the connection, then try again.' }
    }
    if (!isCurrent()) return ACCOUNT_CHANGED
    if (!token) return { ok: false, trouble: 'Sign in with a Google Workspace account to make a team link.' }

    const audience = what.audience ?? 'workspace'
    const key = JSON.stringify([uid, what.diagramId])
    const earlier = unconfirmedLinks.get(key)
    const id = earlier ?? newShareId()
    const lastSeen = earlier === undefined ? null : await resumeLink(id, audience, token, isCurrent)
    if (!isCurrent()) return ACCOUNT_CHANGED
    if (lastSeen === 'unknown') return UNCONFIRMED

    const remember = (version: number, expiresAt: string, publishedAt = new Date().toISOString()): MadeLink => {
      unconfirmedLinks.delete(key)
      // Remembered with what went out, so the next change publishes as an update on it.
      setTeamLinkRecord(id, { version, note: '', summary: '', diagramJson: what.diagramJson, publishedAt, title: what.title, days: what.days, publisherUid: uid }, storage)
      setOrigin(what.diagramId, { share: id, version }, storage)
      return { ok: true, id, version, expiresAt }
    }
    // A first make has seen no version, so it names none, and carries no note yet.
    const made = await sendTeamShare(id, { audience, expectedAudience: audience, title: what.title, days: what.days, diagram: JSON.parse(what.diagramJson), note: '', summary: '', lastSeen }, token)
    if (made.ok) return remember(made.value.version ?? 1, made.value.expiresAt, made.value.publishedAt)
    if (isUnconfirmed(made.reason)) {
      unconfirmedLinks.set(key, id)
      const kept = await fetchTeamShare(id, token)
      const version = kept.ok ? kept.value.version ?? 1 : 0
      return kept.ok && version > (lastSeen ?? 0) ? remember(version, kept.value.expiresAt) : UNCONFIRMED
    }
    // The earlier try reached the service after it was looked for.
    if (earlier !== undefined && made.reason === 'version') return UNCONFIRMED
    return { ok: false, trouble: made.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : shareRefusalReason(made.reason === 'publish-access' ? 'word' : made.reason, 'link') }
  })
}
