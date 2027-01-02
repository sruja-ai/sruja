import { SHARE_ID } from '../../src/io/shareProtocol.ts'
import { bindReader, mayPublish, mayRead, mayReadAddress, type Person } from './accessRules.ts'
import type { Env } from './service.ts'
import { readToLimit, reply } from './http.ts'
import type { ShareRecord } from './records.ts'
import { fingerprintOf, liveReview, reviewData, reviewerFor, type StoredReview } from './reviewDocs.ts'
import { publishedVersionOf, reviewRecords, saveReviewComment } from './reviewRecords.ts'
import { readReview } from './reviewRules.ts'
import type { ShareDb, ShareTransaction } from './shareDb.ts'
import { fromData, isLive } from './shareDocs.ts'
import { generationOf, type SlackNoticeRequest } from './slackRules.ts'
import { reviewNoticeLink } from './words.ts'

export type ChatProvider = {
  authenticate(request: Request): Promise<boolean>
  account(email: string, domain: string, authTime?: number): Promise<{ uid: string; user: string } | undefined>
  direct(user: string): Promise<string | undefined>
  post(space: string, claim: string, body: object): Promise<string | undefined>
}

// An HTTP Workspace add-on uses this URL both as the action function and as the OIDC audience.
export const CHAT_ENDPOINT = 'https://connect.sruja.ai/chat/interactions'

export function reviewCard(version: number, url: string, target: string) {
  const actions = { approve: 'Approve', changes: 'Request changes', comment: 'Comment' }
  return { cardsV2: [{ cardId: 'review', card: {
    header: { title: 'Architecture review · Version ' + version },
    sections: [{ widgets: [
      { textParagraph: { text: 'Open this version and enable Google Chat actions in Sruja. Your response is visible to everyone with access.' } },
      { buttonList: { buttons: [{ text: 'Open version ' + version, onClick: { openLink: { url } } }] } },
      { textInput: { name: 'reason', label: 'Message (required for changes or a comment)', type: 'MULTIPLE_LINE' } },
      { buttonList: { buttons: Object.entries(actions).map(([fn, text]) => ({
        text, onClick: { action: { function: CHAT_ENDPOINT, parameters: [{ key: 'target', value: target }, { key: 'action', value: fn }] } },
      })) } },
    ] }],
  } }] }
}

const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
function receipt(text: string, viewer?: string) {
  const message = viewer ? { text, privateMessageViewer: { name: viewer } } : { text }
  return reply(200, null, { hostAppDataAction: { chatDataAction: { createMessageAction: { message } } } })
}
const unavailable = () => receipt('Open the version in Sruja to check your access, action permission and current decision.')

const support = 'https://app.sruja.ai/google-chat.html'
const preferences = 'Send stop in a direct message to pause review cards or start to resume them.'
const welcome = 'Welcome to Sruja! When a teammate requests an architecture review, they can send you a private card. Sign in to Sruja with your work Google account. Send /help for review steps. ' + preferences
const help = [
  '*Review a version with Sruja*',
  '1. Ask the publisher to assign you a review and send the card to your Google Chat direct messages.',
  '2. Open the version from the card, sign in with your work Google account and select Enable Google Chat actions.',
  '3. Return to the card to approve, request changes or comment. Changes and comments require a message. Everyone with access can see your response.',
  preferences, support,
].join('\n')
const fallback = 'I can’t process that message. Use the buttons on your private review card to respond, or send /help for setup instructions. ' + support

function isPaused(snapshot: { exists: boolean; data?: () => Record<string, unknown> | undefined }) {
  return snapshot.exists && snapshot.data?.()?.paused !== false
}

function optOut(db: ShareDb, user: string) {
  if (/^users\/\d+$/.test(user)) return db.collection('chatOptOuts').doc(user.slice(6))
}

// These verified Workspace triggers never look up reviews or turn message text into a card action.
type WatchProgress = (user: unknown, space: unknown, time: number, operation: string) => void
async function conversation(db: ShareDb, chat: Record<string, unknown>, now: number, watch: WatchProgress) {
  if (record(chat.removedFromSpacePayload)) return reply(200, null, {})
  const { addedToSpacePayload: added, messagePayload: received, appCommandPayload: command } = chat
  const payload = [added, received, command].find(record)
  if (!payload) return
  if (!record(payload.space)) return reply(400, null)
  const direct = payload.space.spaceType === 'DIRECT_MESSAGE'
  const user = record(chat.user) && chat.user.type === 'HUMAN' && typeof chat.user.name === 'string' ? chat.user.name : ''
  // A DM is already private, including when an administrator installed the app.
  if (!direct && !/^users\/\d+$/.test(user)) return reply(400, null)
  const respond = (text: string) => receipt(text, direct ? undefined : user)
  if (record(added)) return respond(welcome)
  if (record(command)) {
    const metadata = command.appCommandMetadata
    const id = record(metadata) && metadata.appCommandId
    return respond(id === 1 || id === '1' ? help : fallback)
  }
  const message = payload.message
  if (!record(message)) return reply(400, null)
  const input = message.argumentText ?? message.text
  const text = typeof input === 'string' ? input.trim().toLowerCase() : ''
  if (text === 'help' || text === '/help') return respond(help)
  if (text !== 'stop' && text !== 'start') return respond(fallback)
  if (!direct) return respond(preferences)
  const marker = optOut(db, user)
  const time = typeof chat.eventTime === 'string' ? Date.parse(chat.eventTime) : NaN
  if (!marker || !Number.isFinite(time) || Math.abs(now - time) > 300000) return respond('Please send your notification preference again.')
  watch(user, payload.space.name, time, text)
  const paused = await db.runTransaction(async tx => {
    const previous = (await tx.get(marker)).data?.()
    // Retain the last explicit choice so retries cannot undo a newer start or stop.
    if (previous && Number(previous.at) >= time) return previous.paused !== false
    await tx.set(marker, { at: time, paused: text === 'stop' })
    return text === 'stop'
  })
  return respond(paused ? 'Review cards are paused. A card already on its way may still arrive. Send start to resume.'
    : 'Review cards are on. Send stop to pause them.')
}

function click(event: unknown, now: number) {
  if (!record(event) || !record(event.chat) || !record(event.commonEventObject)) return
  const { chat, commonEventObject: common } = event
  const payload = chat.buttonClickedPayload
  if (!record(chat.user) || chat.user.type !== 'HUMAN' || typeof chat.eventTime !== 'string' ||
    !record(payload) || !record(payload.space) || payload.space.spaceType !== 'DIRECT_MESSAGE' || !record(payload.message) ||
    !record(common.parameters) || typeof common.parameters.target !== 'string') return
  const time = Date.parse(chat.eventTime)
  const [id, n, claim, ...extra] = common.parameters.target.split('.')
  const version = Number(n)
  const action = common.parameters.action
  if (!Number.isFinite(time) || Math.abs(now - time) > 300000 || !id || !SHARE_ID.test(id) ||
    !Number.isSafeInteger(version) || version < 1 || !claim || !/^[a-f0-9-]{36}$/.test(claim) || extra.length ||
    (action !== 'approve' && action !== 'changes' && action !== 'comment')) return
  const inputs = common.formInputs
  const field = record(inputs) && inputs.reason
  const values = record(field) && record(field.stringInputs) && field.stringInputs.value
  return { id, version, claim, action, time, user: chat.user.name, space: payload.space.name, message: payload.message.name,
    reason: Array.isArray(values) ? values[0] : '' }
}

// The pilot restriction always wins. Dropping a setting must never silently enable every Workspace.
export function chatScope(settings: { CHAT_DOMAIN?: string; CHAT_ALL_WORKSPACES?: string }) {
  if (settings.CHAT_DOMAIN !== undefined) return settings.CHAT_DOMAIN.trim().toLowerCase()
  return settings.CHAT_ALL_WORKSPACES === 'true' ? true : undefined
}

export function chatReviews(db: ShareDb, provider: ChatProvider, scope: string | true, app: string, clock = () => new Date()) {
  const supports = (domain: string | undefined): domain is string =>
    !!domain && (scope === true || scope === domain)

  async function load(tx: ShareTransaction, id: string, version: number, now: Date) {
    const data = (await tx.get(db.collection('shares').doc(id))).data?.()
    if (!data || !isLive(data, now)) return
    const link = fromData(id, data)
    if (link.mode !== 'team' || link.personalTeam || !supports(link.teamDomain) || !link.access?.revision) return
    const doc = db.collection('shares/' + id + '/reviews').doc(String(version))
    const row = (await tx.get(doc)).data?.()
    if (!liveReview(link, row, now)) return
    const review = JSON.parse(String(row.review)) as StoredReview
    if (review.version === version) return { data, link, doc, review, domain: link.teamDomain }
  }

  async function notify(original: ShareRecord, sender: Person, asked: SlackNoticeRequest) {
    const { reviewer: email, version, linkMadeAt } = asked
    const { id, teamDomain: domain } = original
    if (!supports(domain) || !email.endsWith('@' + domain)) return
    // Check eligibility before resolving a private account, then repeat after the network calls.
    async function eligible(tx: ShareTransaction) {
      const now = clock()
      const row = await load(tx, id, version, now)
      if (!row || row.domain !== domain) return
      const { link, review } = row
      if (link.createdAt.toISOString() !== linkMadeAt || link.ownerUid !== original.ownerUid ||
        link.ownershipEpoch !== original.ownershipEpoch || link.access?.revision !== original.access?.revision ||
        !mayPublish(link, sender.uid, now) || !mayReadAddress(link, email) ||
        !review.reviewers.some(one => one.email === email && !one.uid)) return
      const published = await publishedVersionOf(db, tx, id, link, version)
      if (!published || await fingerprintOf(published.diagramJson) !== review.fingerprint) return
      const generation = generationOf(review, email)
      const prior = review.chat?.[email]
      return { ...row, generation, prior: prior?.generation === generation ? prior.state : undefined }
    }
    const first = await db.runTransaction(eligible)
    if (!first || first.prior) return first?.prior
    const account = await provider.account(email, domain)
    if (!account) return
    const marker = optOut(db, account.user)
    if (!marker || isPaused(await marker.get())) return
    const space = await provider.direct(account.user)
    if (!space) return
    const claim = crypto.randomUUID()
    const result = await db.runTransaction(async tx => {
      const row = await eligible(tx)
      if (!row || row.generation !== first.generation || row.prior) return row?.prior
      if (isPaused(await tx.get(marker))) return
      const { review, link, doc, generation } = row
      const recipient = { uid: account.uid, email }
      // Check the UID on bound invitations without binding an unopened invitation on the user's behalf.
      if (!bindReader(link, recipient).ok || reviewerFor(review, recipient)?.email !== email || !link.access?.revision) return
      const notices = review.chat ??= {}
      notices[email] = { ...account, claim, generation, space, revision: link.access.revision,
        owner: link.ownerUid, epoch: link.ownershipEpoch ?? 0, at: clock().toISOString(), state: 'sending' }
      await tx.set(doc, reviewData(link, review))
      return 'claimed' as const
    })
    if (result !== 'claimed') return result
    const url = reviewNoticeLink(app, id, version, linkMadeAt) + '&review=chat'
    const message = await provider.post(space, claim, reviewCard(version, url, [id, version, claim].join('.'))).catch(() => undefined)
    return db.runTransaction(async tx => {
      const row = await load(tx, id, version, clock())
      const entry = row?.review.chat?.[email]
      if (!row || entry?.claim !== claim) return
      entry.state = message ? 'sent' : 'uncertain'
      if (message) entry.message = message
      await tx.set(row.doc, reviewData(row.link, row.review))
      return entry.state
    })
  }

  async function interact(request: Request, now: number, limiter?: Env['UPLOADS']) {
    if (!await provider.authenticate(request)) return reply(401, null)
    const body = await readToLimit(request, 128 * 1024)
    if (!body.ok) return reply(400, null)
    let event: unknown
    try { event = JSON.parse(new TextDecoder().decode(body.bytes)) } catch { return reply(400, null) }
    // Start before Firestore reads, but never send to a destination supplied only by the event.
    let progress: Promise<unknown> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const watch: WatchProgress = (user, space, time, operation) => {
      if (typeof user !== 'string' || !/^users\/\d+$/.test(user) || typeof space !== 'string') return
      async function notifyProgress() {
        const direct = await provider.direct(String(user))
        if (!direct || direct !== space) return
        const key = await fingerprintOf('progress:' + direct + ':' + time + ':' + operation)
        await provider.post(direct, key, { text: 'Sruja is still checking your request. Please wait for confirmation before trying again.' })
      }
      timer = setTimeout(() => {
        progress = notifyProgress().catch(() => undefined)
      }, Math.max(0, 1200 - (clock().getTime() - now)))
    }
    try {
      return await respond(event, now, watch, limiter)
    } finally {
      clearTimeout(timer)
      await progress
    }
  }

  async function respond(event: unknown, now: number, watch: WatchProgress, limiter?: Env['UPLOADS']) {
    if (record(event) && record(event.chat)) {
      const response = await conversation(db, event.chat, now, watch)
      if (response) return response
    }
    const target = click(event, now)
    if (!target) return reply(400, null)
    const { id, version, claim, action, reason } = target
    const { space, message, user, time } = target
    watch(user, space, time, claim + ':' + action)
    async function resolve(tx: ShareTransaction) {
      const at = clock()
      const row = await load(tx, id, version, at)
      if (!row) return
      const { link, review, domain } = row
      for (const reviewer of review.reviewers) {
        const email = reviewer.email
        const entry = review.chat?.[email]
        if (reviewer.uid || !email.endsWith('@' + domain) || entry?.claim !== claim || entry.state !== 'sent' ||
          entry.space !== space || !entry.message || entry.message !== message || entry.user !== user ||
          entry.generation !== generationOf(review, email) || entry.revision !== link.access?.revision ||
          entry.owner !== link.ownerUid || entry.epoch !== (link.ownershipEpoch ?? 0) ||
          !entry.grant || entry.grant.until <= at.getTime() || entry.grant.since > time ||
          !mayRead(link, entry.uid) || !mayReadAddress(link, email) || reviewerFor(review, { uid: entry.uid, email }) !== reviewer) continue
        return { ...row, email, entry, grant: entry.grant, at }
      }
    }
    const card = await db.runTransaction(resolve)
    if (!card) return unavailable()
    const { uid } = card.entry
    if (limiter && !(await limiter.limit({ key: 'review:' + uid })).success) return reply(429, null)
    const change = readReview({ action: action === 'comment' ? 'changes' : action, version, reason, linkMadeAt: card.link.createdAt.toISOString() })
    if (typeof change === 'string' || !('reason' in change)) return receipt('Enter a valid message of up to 1,000 characters.')
    const account = await provider.account(card.email, card.domain, card.grant.authTime)
    if (account?.uid !== uid || account.user !== card.entry.user) return unavailable()
    const saved = await db.runTransaction(async tx => {
      const fresh = await resolve(tx)
      if (!fresh || fresh.domain !== card.domain || fresh.entry.uid !== uid || fresh.grant.since !== card.grant.since || fresh.email !== card.email) return false
      const { link, review, at, data } = fresh
      if (action === 'comment') return saveReviewComment(db, tx, link, review, fresh.email, change.reason, 'chat:' + claim + ':' + target.time, at)
      const result = await reviewRecords(db, id).review(tx, link, data, { uid, email: fresh.email }, at, change)
      return 'outcome' in result
    })
    if (saved === 'full') return receipt('Comment limit reached. Continue in Sruja.')
    const label = action === 'comment' ? 'Comment added' : action === 'approve' ? 'Approval recorded' : 'Changes requested'
    return saved ? receipt(label + ' for version ' + version + ' in Sruja.') : unavailable()
  }
  return { supports, notify, interact }
}
