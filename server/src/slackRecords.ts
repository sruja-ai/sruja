import { mayPublish, mayRead, mayReadAddress, type Person } from './accessRules.ts'
import type { LinkIdentity, OwnerWrite, ShareRecord, SlackClaim, SlackRefusal, SlackSettlement } from './records.ts'
import { publishedVersionOf } from './reviewRecords.ts'
import { decidedBy, fingerprintOf, liveReview, reviewData, type SlackNoticeRecord, type StoredReview } from './reviewDocs.ts'
import { withReader } from './readerTransaction.ts'
import { alreadyNotified, generationOf, noticeEntryFor, noticeHistoryKey, readSlack, readSlackPending, SLACK_CONNECT_FOR, slackCanNotify, slackInstalledBy, type SlackInstallation, type SlackNoticeRequest, type SlackPending } from './slackRules.ts'
import { belongsTo, isLive, isSameLink, isSameOwner, readJson } from './shareDocs.ts'
import type { SlackWorkspaces } from './slackWorkspaces.ts'
import type { SlackInstall } from './slackProvider.ts'
import type { ShareDb, ShareDoc, ShareTransaction } from './shareDb.ts'

/*
 * The Slack side of a team link, kept on the link's own document: `slack`, one JSON string with the installation, and
 * `slackPending`, the one-time state of a connect until the owner finishes it. A notice to a reviewer is claimed on the
 * review's document before anything is sent, checked again right before it is posted, and settled there afterwards. Nothing
 * here speaks to Slack: `routes/slack.ts` does, between the claim, the recheck and the settlement.
 */

const pendingIn = (data: Record<string, unknown>) => readSlackPending(readJson(data.slackPending))
const ranOut = (pending: { at: string }, now: Date) => now.getTime() - Date.parse(pending.at) > SLACK_CONNECT_FOR

/** What the link and the review still say about telling this reviewer, as they are in the transaction. */
type Due = { previewJson?: string; doc: ShareDoc; review: StoredReview; email: string; generation: number; installation: SlackInstallation; token: string }

/**
 * Everything a notice needs to stand, read in the transaction that read the link as it is now: the sender may publish, the link
 * is the one asked about, its owner's installation is there and whole, the review is live and its version kept, and the address is
 * still an undecided reviewer who can open the link. Asked once before a claim and once before a post, since a lookup in Slack
 * takes a moment and the link can change meanwhile.
 */
async function noticeDue(tx: ShareTransaction, db: ShareDb, current: ShareRecord, sender: Person, asked: SlackNoticeRequest, now: Date, workspaces?: SlackWorkspaces): Promise<Due | SlackRefusal> {
  if (!mayPublish(current, sender.uid, now)) return { error: 'review-role' }
  if (asked.linkMadeAt !== current.createdAt.toISOString()) return { error: 'review-missing' }
  const installation = current.slack
  // No workspace, one withdrawn at Slack, or one an earlier owner left behind: nothing is sent.
  if (!installation || installation.revoked || !slackInstalledBy(installation, current.ownerUid)) return { error: 'slack-none' }
  if (!slackCanNotify(installation)) return { error: 'slack-scope' }
  const doc = db.collection(`shares/${current.id}/reviews`).doc(String(asked.version))
  const row = (await tx.get(doc)).data?.()
  if (!liveReview(current, row, now)) return { error: 'review-missing' }
  const review = JSON.parse(String(row.review)) as StoredReview
  // The version's own copy must still be kept: a link to one that left the history opens nothing.
  const snapshot = await publishedVersionOf(db, tx, current.id, current, asked.version)
  if (!snapshot || await fingerprintOf(snapshot.diagramJson) !== review.fingerprint) return { error: 'review-missing' }
  const email = asked.reviewer
  if (workspaces && !email.endsWith('@' + current.teamDomain) &&
    (workspaces.selfService || !(current.access?.audience === 'named' && current.access.readers.some(one => one.external && one.email === email)))) return { error: 'reviewer-shut-out' }
  const reviewer = review.reviewers.find((one) => one.email === email)
  // Replaced meanwhile, or never named: the address sent is not on the review.
  if (!reviewer) return { error: 'reviewer-gone' }
  if (decidedBy(review, reviewer)) return { error: 'reviewer-decided' }
  // Access is rechecked on the link as it is now: a reader taken off the link is not told where it is.
  if (reviewer.uid === undefined ? !mayReadAddress(current, email) : !mayRead(current, reviewer.uid)) return { error: 'reviewer-shut-out' }
  const grant = workspaces && installation.grantId ? await workspaces.read(current, now, tx) : null
  const token = workspaces
    ? (grant && grant.id === installation.grantId && grant.teamId === installation.teamId ? grant.token : undefined)
    : installation.token
  if (!token) return { error: 'slack-none' }
  const previewJson = !workspaces?.selfService && asked.preview && grant?.previews && workspaces?.scopes.includes('files:write') ? snapshot.diagramJson : undefined
  return { doc, review, email, previewJson, generation: generationOf(review, email), installation, token }
}

export function slackRecords(db: ShareDb, clock: () => Date = () => new Date(), slackWorkspaces?: SlackWorkspaces) {
  const at = (id: string) => db.collection('shares').doc(id)
  return {
    slackWorkspaces,
    async pendingSlackConnect(id: string, state: string, now: Date): Promise<{ by: string; redirect: string } | null> {
      const data = (await at(id).get()).data?.()
      if (!data) return null
      const pending = pendingIn(data)
      // The owner alone starts a connect, and the link must still be theirs when Slack answers. One already being finished is not handed on again.
      if (!pending || pending.finishId !== undefined || pending.state !== state || pending.by !== data.ownerUid || ranOut(pending, now)) return null
      return { by: pending.by, redirect: pending.redirect }
    },
    async beginSlackConnect(id: string, link: LinkIdentity, pending: SlackPending): Promise<OwnerWrite> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        if (!isSameOwner(data, link)) return 'refused'
        if (!isLive(data, clock())) return 'gone'
        const existing = readSlack(readJson(data.slack))
        if (existing && slackInstalledBy(existing, String(data.ownerUid ?? '')) && pending.expectedTeamId !== existing.teamId) return 'refused'
        await tx.update(at(id), { slackPending: JSON.stringify(pending) })
        return 'ok'
      })
    },
    async claimSlackPending(id: string, link: LinkIdentity, state: string, by: string, now: Date): Promise<{ redirect: string; finishId: string; expectedTeamId?: string } | 'gone' | 'refused'> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, now)) return 'gone'
        if (!isSameOwner(data, link) || data.ownerUid !== by) return 'refused'
        const pending = pendingIn(data)
        if (!pending || pending.finishId !== undefined || pending.state !== state || pending.by !== by || ranOut(pending, now)) return 'refused'
        const finishId = crypto.randomUUID()
        await tx.update(at(id), { slackPending: JSON.stringify({ ...pending, finishId }) })
        return { redirect: pending.redirect, finishId, ...(pending.expectedTeamId === undefined ? {} : { expectedTeamId: pending.expectedTeamId }) }
      })
    },
    async clearSlackPending(id: string, link: LinkIdentity, finishId: string): Promise<void> {
      await db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return
        const pending = pendingIn(data)
        if (!pending || pending.finishId !== finishId) return
        await tx.update(at(id), { slackPending: db.deleteField })
      })
    },
    async finishSlackConnect(id: string, link: LinkIdentity, state: string, finishId: string, installation: SlackInstall, by: string, _now: Date): Promise<OwnerWrite | 'slack-conflict' | 'slack-expired'> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        // The owner who started the connect must still own the link: an installation is the owner's alone.
        if (!isSameOwner(data, link) || data.ownerUid !== by) return 'refused'
        const committedAt = clock()
        if (!isLive(data, committedAt)) return 'gone'
        const pending = pendingIn(data)
        // The claimed state the owner sent back must still be the one waiting on this link, for this owner, and still within its ten minutes.
        if (!pending || pending.finishId !== finishId || pending.state !== state || pending.by !== by) return 'refused'
        if (ranOut(pending, committedAt)) return 'slack-expired'
        const existing = readSlack(readJson(data.slack))
        if (existing && slackInstalledBy(existing, by) && existing.teamId !== installation.teamId) return 'slack-conflict'
        if (pending.expectedTeamId !== undefined && installation.teamId !== pending.expectedTeamId) return 'slack-conflict'
        const binding = slackWorkspaces ? await slackWorkspaces.install(tx, link, installation, committedAt, pending.at) :
          { id: crypto.randomUUID(), teamId: installation.teamId, teamName: installation.teamName, token: installation.token, scopes: installation.scopes, by, at: committedAt.toISOString() }
        if (!binding) return 'slack-conflict'
        await tx.update(at(id), {
          slack: JSON.stringify(binding),
          slackPending: db.deleteField,
        })
        return 'ok'
      })
    },
    async clearSlack(id: string, link: LinkIdentity): Promise<OwnerWrite> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        if (!isSameOwner(data, link)) return 'refused'
        await tx.update(at(id), { slack: db.deleteField, slackPending: db.deleteField })
        return 'ok'
      })
    },
    async claimSlackNotice(link: ShareRecord, sender: Person, asked: SlackNoticeRequest): Promise<SlackClaim | SlackRefusal | false> {
      return withReader(db, clock, link.id, link, sender.uid, async (tx, current, _data, now) => {
        const due = await noticeDue(tx, db, current, sender, asked, now, slackWorkspaces)
        if ('error' in due) return due
        const before = alreadyNotified(due.review, due.installation.teamId, due.email, due.generation)
        if (before) {
          const seen = noticeEntryFor(due.review, due.installation.teamId, due.email, due.generation)
          return { error: 'slack-duplicate', state: before, at: seen?.at ?? now.toISOString() }
        }
        const claimId = crypto.randomUUID()
        const entry: SlackNoticeRecord = { claimId, slackId: due.installation.id, teamId: due.installation.teamId, generation: due.generation, state: 'pending', at: now.toISOString(), by: sender.uid }
        const historyKey = noticeHistoryKey(due.installation.teamId, due.generation, due.email)
        await tx.set(due.doc, reviewData(current, {
          ...due.review,
          notified: { ...(due.review.notified ?? {}), [due.email]: entry },
          notifiedByWorkspace: { ...(due.review.notifiedByWorkspace ?? {}), [historyKey]: entry },
        }))
        return { ...(due.previewJson ? { previewJson: due.previewJson } : {}), ...(due.installation.grantId ? { grantId: due.installation.grantId } : {}), claimId, slackId: due.installation.id, token: due.token, teamId: due.installation.teamId, email: due.email, generation: due.generation, linkMadeAt: current.createdAt.toISOString(), version: asked.version }
      })
    },
    async recheckSlackNotice(link: ShareRecord, sender: Person, asked: SlackNoticeRequest, claim: SlackClaim): Promise<boolean> {
      return withReader(db, clock, link.id, link, sender.uid, async (tx, current, _data, now) => {
        const due = await noticeDue(tx, db, current, sender, asked, now, slackWorkspaces)
        if ('error' in due) return false
        // The claim itself: still the one waiting, made under the installation and workspace that are there now, for this generation of the place.
        if (due.previewJson !== claim.previewJson || due.installation.id !== claim.slackId || due.installation.teamId !== claim.teamId) return false
        const entry = noticeEntryFor(due.review, claim.teamId, due.email, claim.generation)
        return entry !== undefined && entry.claimId === claim.claimId && entry.slackId === claim.slackId && entry.teamId === claim.teamId && entry.state === 'pending' && entry.generation === claim.generation && due.generation === claim.generation
      })
    },
    async settleSlackNotice(id: string, link: Pick<LinkIdentity, 'createdAt'>, version: number, email: string, claim: Pick<SlackClaim, 'claimId' | 'slackId' | 'teamId' | 'generation'>, outcome: SlackSettlement): Promise<void> {
      await db.runTransaction(async (tx) => {
        const doc = db.collection(`shares/${id}/reviews`).doc(String(version))
        const row = (await tx.get(doc)).data?.()
        // A review of an earlier link under the id, or one gone since, is left alone.
        if (!row || !belongsTo(link, row.linkMadeAt, row.askedAt)) return
        const review = JSON.parse(String(row.review)) as StoredReview
        const matches = (entry: SlackNoticeRecord | undefined): entry is SlackNoticeRecord =>
          entry !== undefined && entry.state === 'pending' && entry.claimId === claim.claimId && entry.slackId === claim.slackId && entry.teamId === claim.teamId && entry.generation === claim.generation
        const historyKey = noticeHistoryKey(claim.teamId, claim.generation, email)
        const latest = review.notified?.[email]
        const historic = review.notifiedByWorkspace?.[historyKey]
        const updateLatest = matches(latest)
        const updateHistoric = matches(historic)
        // Only the claim still waiting is settled, and only by the result of that exact claim, installation, workspace and assignment generation.
        if (!updateLatest && !updateHistoric) return
        const next: StoredReview = {
          ...review,
          ...(updateLatest ? { notified: { ...review.notified, [email]: { ...latest, ...outcome } } } : {}),
          ...(updateHistoric ? { notifiedByWorkspace: { ...review.notifiedByWorkspace, [historyKey]: { ...historic, ...outcome } } } : {}),
        }
        await tx.update(doc, { review: JSON.stringify(next) })
      })
    },
    async revokeSlack(id: string, link: LinkIdentity, slackId: string, teamId: string): Promise<void> {
      await db.runTransaction(async (tx) => {
        const data = (await tx.get(at(id))).data?.()
        const installation = data && readSlack(readJson(data.slack))
        // Only the installation the claim was made under: a failure of an old token says nothing of a later one or another owner's.
        if (!data || !isSameLink(data, link) || !installation || installation.id !== slackId || installation.teamId !== teamId || !slackInstalledBy(installation, String(data.ownerUid ?? '')) || installation.revoked) return
        await tx.update(at(id), { slack: JSON.stringify({ ...installation, revoked: true }) })
      })
    },
  }
}
