import { SHARE_ID } from '../../src/io/shareProtocol.ts'
import { mayRead, mayReadAddress } from './accessRules.ts'
import type { Limiter } from './firestoreLimiter.ts'
import { reply } from './http.ts'
import { fingerprintOf, liveReview, reviewData, reviewerFor, type StoredReview } from './reviewDocs.ts'
import { publishedVersionOf, reviewRecords } from './reviewRecords.ts'
import { readReview } from './reviewRules.ts'
import type { ShareDb, ShareTransaction } from './shareDb.ts'
import { fromData, isLive } from './shareDocs.ts'
import { actionModal, labels, resultModal, type SlackAction } from './slackCard.ts'
import { signedSlackBody } from './slackEvents.ts'
import type { SlackProvider } from './slackProvider.ts'
import { generationOf, noticeEntryFor, slackInstalledBy, slackRecipientOf } from './slackRules.ts'
import type { SlackWorkspaces } from './slackWorkspaces.ts'

const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const invalid = () => reply(400, null)
const unavailable = 'This action is unavailable. Open the version in Sruja to check your access and decision.'
const update = (text: string) => reply(200, null, { response_action: 'update', view: resultModal(text) })
const actionOf = (value: unknown) => typeof value === 'string' && Object.hasOwn(labels, value) ? value as SlackAction : null

type Target = { id: string; version: number; claim: string; team: string; user: string }
function targetOf(value: unknown, team: string, user: string): Target | null {
  if (typeof value !== 'string') return null
  const [id, n, claim, ...rest] = value.split('.')
  const version = Number(n)
  if (!id || !SHARE_ID.test(id) || !Number.isSafeInteger(version) || version < 1 || !claim || !/^[a-f0-9-]{36}$/.test(claim) || rest.length) return null
  return { id, version, claim, team, user }
}

/** Resolve only a successful DM to this exact Slack user, installation and current assignment. */
async function resolveCard(db: ShareDb, tx: ShareTransaction, workspaces: SlackWorkspaces, target: Target, now: Date) {
  const { id, version, claim, team, user } = target
  const data = (await tx.get(db.collection('shares').doc(id))).data?.()
  if (!data || !isLive(data, now)) return
  const link = fromData(id, data)
  const install = link.slack
  if (link.mode !== 'team' || !install || install.revoked || !slackInstalledBy(install, link.ownerUid) || install.teamId !== team) return
  const grant = await workspaces.read(link, now, tx)
  if (!grant || grant.teamId !== team || install.grantId !== grant.id) return
  const doc = db.collection(`shares/${id}/reviews`).doc(String(version))
  const row = (await tx.get(doc)).data?.()
  if (!liveReview(link, row, now)) return
  const review = JSON.parse(String(row.review)) as StoredReview
  if (review.version !== version) return
  for (const reviewer of review.reviewers) {
    const email = reviewer.email
    const generation = generationOf(review, email)
    const entry = noticeEntryFor(review, team, email, generation)
    if (entry?.claimId !== claim || entry.slackId !== install.id || entry.teamId !== team ||
      entry.recipient !== user || entry.generation !== generation || entry.state !== 'sent' || !entry.ts) continue
    const binding = review.slackGrants?.[claim]
    const external = email.split('@')[1] !== link.teamDomain
    const enabled = binding && (!external || (link.access?.audience === 'named' &&
      link.access.readers.some(one => one.external && one.uid === binding.uid && one.email === email))) && binding.until > now.getTime() && binding.revision === link.access?.revision &&
      !reviewer.uid && mayRead(link, binding.uid) && mayReadAddress(link, email) &&
      reviewerFor(review, { uid: binding.uid, email }) === reviewer
    return { data, doc, link, review, token: grant.token, email, ts: entry.ts, binding: enabled ? binding : undefined }
  }
}

export function slackInteractions(db: ShareDb, workspaces: SlackWorkspaces, provider: SlackProvider, secret: string,
  verifyAccount: (uid: string, email: string, authTime: number) => Promise<boolean>, clock = () => new Date()) {
  const verify = signedSlackBody(secret)
  const read = (target: Target) => db.runTransaction(tx => resolveCard(db, tx, workspaces, target, clock()))
  return async (request: Request, now: number, limiter?: Limiter) => {
    if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/x-www-form-urlencoded') return invalid()
    const signed = await verify(request, now)
    if (signed instanceof Response) return signed
    const params = new URLSearchParams(signed.text).getAll('payload')
    if (params.length !== 1) return invalid()
    let payload: unknown
    try { payload = JSON.parse(params[0]!) } catch { return invalid() }
    if (!object(payload) || payload.api_app_id !== workspaces.app || !object(payload.team) || !object(payload.user) ||
      typeof payload.team.id !== 'string' || typeof payload.user.id !== 'string') return invalid()
    const team = payload.team.id
    const user = payload.user.id
    if (payload.is_enterprise_install === true) return invalid()
    if (payload.user.team_id !== undefined && payload.user.team_id !== team) return invalid()
    if (limiter && !(await limiter.limit({ key: `slack-action:${team}:${user}`, max: 30 })).success) return reply(429, null)
    if (payload.type === 'block_actions') {
      const { actions, container, trigger_id: trigger } = payload
      if (!Array.isArray(actions) || actions.length !== 1 || !object(actions[0]) || !object(container) ||
        container.type !== 'message' || typeof container.channel_id !== 'string' || !container.channel_id.startsWith('D') ||
        typeof trigger !== 'string' || !trigger || !provider.openModal) return invalid()
      const button = actions[0]
      const action = actionOf(typeof button.action_id === 'string' && button.action_id.startsWith('sruja_') ? button.action_id.slice(6) : null)
      const target = targetOf(button.value, team, user)
      if (!target || !action) return invalid()
      const card = await read(target)
      if (!card || card.ts !== container.message_ts) return reply(403, null)
      const modal = card.binding
        ? actionModal(target.version, action, JSON.stringify([button.value, action, card.binding.nonce]))
        : resultModal('Open the diagram in Sruja and enable Slack actions in Version review. Only pending assignments can be reviewed here.')
      return reply(await provider.openModal(card.token, trigger, modal) ? 200 : 503, null)
    }

    const view = payload.view
    if (payload.type !== 'view_submission' || !object(view) || view.callback_id !== 'sruja_review' || (view.app_id !== undefined && view.app_id !== workspaces.app) ||
      typeof view.private_metadata !== 'string' || typeof view.id !== 'string' || !/^V[A-Z0-9]+$/.test(view.id) ||
      !object(view.state) || !object(view.state.values) || !object(view.state.values.review) || !object(view.state.values.review.body)) return invalid()
    let meta: unknown
    try { meta = JSON.parse(view.private_metadata) } catch { return invalid() }
    if (!Array.isArray(meta) || meta.length !== 3 || typeof meta[2] !== 'string') return invalid()
    const target = targetOf(meta[0], team, user)
    const action = actionOf(meta[1])
    if (!target || !action) return invalid()
    const card = await read(target)
    if (!card?.binding || card.binding.nonce !== meta[2]) return update(unavailable)
    const { uid, authTime } = card.binding
    if (!Number.isFinite(authTime)) return update(unavailable)
    const viewId = view.id
    const change = readReview({ action: action === 'comment' ? 'changes' : action, version: target.version,
      linkMadeAt: card.link.createdAt.toISOString(), reason: view.state.values.review.body.value ?? '' })
    if (typeof change === 'string' || !('reason' in change)) {
      return reply(200, null, { response_action: 'errors', errors: { review: 'Enter a valid message of up to 1,000 characters.' } })
    }
    // Network calls stay outside the retried transaction. Never follow a response_url supplied by a payload.
    const [verified, lookup] = await Promise.all([verifyAccount(uid, card.email, authTime), provider.lookupByEmail(card.token, card.email)])
    const recipient = lookup.ok && slackRecipientOf(team, card.email, lookup.user)
    if (!verified || !recipient || typeof recipient === 'string' || recipient.id !== user) return update(unavailable)

    const saved = await db.runTransaction(async tx => {
      const at = clock()
      const fresh = await resolveCard(db, tx, workspaces, target, at)
      if (!fresh?.binding || fresh.binding.uid !== uid || fresh.binding.nonce !== meta[2] || fresh.email !== card.email ||
        fresh.link.createdAt.getTime() !== card.link.createdAt.getTime()) return false
      // Avoid starting a write if the Slack acknowledgement window is already closing.
      if (clock().getTime() - now >= 2500) return false
      const { link, review } = fresh
      if (action === 'comment') {
        const comments = review.comments ??= []
        if (comments.some(one => one.viewId === viewId)) return true
        if (comments.length >= 50 || comments.filter(one => one.by === fresh.email).length >= 5) return 'full'
        const published = await publishedVersionOf(db, tx, target.id, link, target.version)
        if (!published || await fingerprintOf(published.diagramJson) !== review.fingerprint) return false
        if (clock().getTime() - now >= 2500) return false
        comments.push({ by: fresh.email, text: change.reason, at: at.toISOString(), viewId })
        await tx.set(fresh.doc, reviewData(link, review))
        return true
      }
      const result = await reviewRecords(db, target.id).review(tx, link, fresh.data, { uid, email: fresh.email }, at, change)
      return 'outcome' in result
    })
    if (saved === 'full') return update('Comment limit reached. Continue the discussion in Sruja.')
    const receipt = action === 'comment' ? 'Comment added' : action === 'approve' ? 'Approval recorded' : 'Changes requested'
    return update(saved ? `${receipt} for version ${target.version} in Sruja.` : unavailable)
  }
}
