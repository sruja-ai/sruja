import { cancelTeamShare } from '../io/cancelTeamShare.ts'
import type { Audience } from '../io/linkAccess.ts'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { signInForTeamLinksMessage } from '../io/githubSignIn.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchTeamShare, newShareId, shareRefusalReason } from '../io/share.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { whileSharing } from '../state/diagramLink.ts'
import { awaitPendingLink, endPendingWait, forgetPendingLink, lostLinksOf } from '../state/pendingLinks.ts'
import { originOf, ownedRecordOf, setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'

type NewLink = { audience?: Audience | 'personal'; diagramId: string; diagramJson: string; includesEvidence?: boolean; title: string; days: 30 | 90 | 365; previousShare?: string | null }
type MadeLink = { ok: true; id: string; version: number; expiresAt: string } | { ok: false; trouble: string }

const ACCOUNT_CHANGED = { ok: false, trouble: 'Your account changed, so no link was made.' } as const
const UNCONFIRMED = { ok: false, trouble: 'We couldn’t confirm whether the link was made. Check the connection, then try again.' } as const

const SIGN_IN_AGAIN = 'Your sign-in is too old for a team link. Sign in again, then try once more.'
const activeCreations = new Set<string>()

/** Whether a refusal leaves open that the service made the link. `version` says a link has this new id, so an earlier delivery of the request made it. */
const isUnconfirmed = (reason: string): boolean => reason === 'no-answer' || reason === 'bad-answer' || reason === 'unknown' || reason === 'version'

/**
 * Settles the links this account asked for earlier without an answer. A link that was not made can no longer be. Returns
 * null when nothing is left open, or what to tell the person: a link that was made after all is theirs to keep or stop.
 */
async function settleLostLinks(uid: string, token: string, storage: StorageLike): Promise<string | null> {
  for (const { id, title } of lostLinksOf(uid, storage)) {
    const settled = await cancelTeamShare(id, token)
    if (!settled.ok) return settled.reason === 'word' ? SIGN_IN_AGAIN : UNCONFIRMED.trouble
    forgetPendingLink(id, storage)
    if (settled.value.made) return `An earlier try did make a link${title ? `, “${title}”` : ''}. Find it in My links in the Library to copy or stop it, or try again to make another.`
  }
  return null
}

/**
 * Makes a team link for a diagram and remembers it under that diagram's id, whichever diagram is open by the time
 * the service answers. Returns the link's id, version and expiry, or what to tell the person when it was not made.
 * Nothing is sent when the account changes before the request, or while an earlier link is still in doubt.
 */
export async function makeTeamLink(what: NewLink, storage: StorageLike = pageStorage()): Promise<MadeLink> {
  const uid = firebaseAuth().current()?.uid
  const key = JSON.stringify([uid, what.diagramId])
  if (activeCreations.has(key)) return { ok: false, trouble: 'A team link is already being made for this diagram. Wait for it to finish.' }
  activeCreations.add(key)
  try {
    return await createTeamLink(what, uid, storage)
  } finally {
    activeCreations.delete(key)
  }
}

function createTeamLink(what: NewLink, uid: string | undefined, storage: StorageLike): Promise<MadeLink> {
  return whileSharing(what.diagramId, async () => {
    const owner = ownerOf(firebaseAuth().current())
    const isCurrent = () => ownerOf(firebaseAuth().current()) === owner
    let token: string | null
    try {
      token = await firebaseAuth().idToken(true)
    } catch {
      // A forced refresh asks the network, and rejects when it cannot be reached.
      return { ok: false, trouble: 'Your sign-in could not be checked, so no link was made. Check the connection, then try again.' }
    }
    if (!isCurrent()) return ACCOUNT_CHANGED
    if (!token) return { ok: false, trouble: signInForTeamLinksMessage() }

    const inDoubt = await settleLostLinks(uid ?? '', token, storage)
    if (!isCurrent()) return ACCOUNT_CHANGED
    if (inDoubt !== null) return { ok: false, trouble: inDoubt }

    // A reopened form can still be showing the creation choices after the previous form saved a link.
    const home = originOf(what.diagramId, storage)
    if (what.previousShare !== undefined && home && home.share !== what.previousShare && ownedRecordOf(home.share, storage)) {
      return { ok: true, id: home.share, version: home.version, expiresAt: '' }
    }
    const id = newShareId()
    const remember = (expiresAt: string, publishedAt = new Date().toISOString()): MadeLink => {
      // This diagram was sent as version 1, even if recovery found a newer version on the link.
      const version = 1
      forgetPendingLink(id, storage)
      // Remembered with what went out, so the next change publishes as an update on it.
      setTeamLinkRecord(id, { version, note: '', summary: '', diagramJson: what.diagramJson, includesEvidence: what.includesEvidence, publishedAt, title: what.title, days: what.days, publisherUid: uid }, storage)
      setOrigin(what.diagramId, { share: id, version }, storage)
      return { ok: true, id, version, expiresAt }
    }
    awaitPendingLink({ id, uid: uid ?? '', title: what.title }, storage)
    // A first make has seen no version, so it names none, and carries no note yet.
    try {
      const made = await sendTeamShare(id, { audience: what.audience ?? 'workspace', title: what.title, days: what.days, diagram: JSON.parse(what.diagramJson), note: '', summary: '', lastSeen: null }, token)
      if (made.ok) return remember(made.value.expiresAt, made.value.publishedAt)
      if (isUnconfirmed(made.reason)) {
        const settled = await cancelTeamShare(id, token)
        if (!settled.ok) return UNCONFIRMED
        if (settled.value.made) {
          const kept = await fetchTeamShare(id, token)
          return kept.ok ? remember(kept.value.expiresAt) : UNCONFIRMED
        }
        forgetPendingLink(id, storage)
        return { ok: false, trouble: 'The share service did not answer in time, so no link was made. Try again.' }
      }
      forgetPendingLink(id, storage)
      if (made.reason === 'publish-access') return { ok: false, trouble: 'This try was given up from another tab, so no link was made. Try again.' }
      return { ok: false, trouble: made.reason === 'word' ? SIGN_IN_AGAIN : shareRefusalReason(made.reason, 'link') }
    } finally {
      endPendingWait(id)
    }
  })
}
