import { readSlackNotice } from '../slackRules.ts'
import { externalReader, signInIsFresh, TEAM_SESSION_MS } from './reader.ts'
import { isPersonalAccount, readToLimit, reply, withinReadBudget, type Allowed, type Who } from '../http.ts'
import type { ReviewQueue, WaitingReview } from '../../../src/io/linkReview.ts'
import type { ShareRecord } from '../records.ts'
import { readReview } from '../reviewRules.ts'
import type { Env } from '../service.ts'
import { mayOpen, verifiedPerson } from './reader.ts'
import { admitWithoutTelling, signInForTeam } from './team.ts'

/*
 * Who reviews a version of a team link, and how it stands: `GET` and `POST /s/{id}/review`. `GET /reviews` lists what
 * waits for the caller on every link of their Workspace.
 */

/** The most waiting reviews one answer lists. Each one is checked against its link as it is now. */
const QUEUE_LIMIT = 50
// Bound concurrent reads and transactions even when a reviewer has hundreds of links.
const LINKS_PER_BATCH = 4

async function readChange(request: Request) {
  try {
    const body = await readToLimit(request, 8 * 1024)
    if (body.ok) {
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes))
      return value?.action === 'chat-notify' ? readSlackNotice({ ...value, action: 'notify' }) : readReview(value)
    }
  } catch {
    // A partial body or decoder error can contain private words.
  }
  return 'word' as const
}

export async function teamReview(request: Request, env: Env, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: number): Promise<Response> {
  const access = await admitWithoutTelling(request, env, record, gone, now, allowed, true)
  if (access instanceof Response) return access
  const person = verifiedPerson(access.who)
  if (externalReader(access.record, access.who, now)) person.external = true
  if (request.method === 'POST') {
    if (!env.REVIEW_WRITES) return reply(503, allowed, { error: 'setup' })
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `review:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
    // Every request and every decision is recorded with an address.
    if (!person.email) return reply(403, allowed, { error: 'word' })
  } else if (request.method === 'GET') {
    // Every review document is read, so the full read is counted like a write. The standing and assignments projections
    // cost the same store read, but the portfolio and access scans call them once per link, so they take the account's
    // wider read budget instead (#1002).
    const view = new URL(request.url).searchParams.get('view')
    if (view === 'standing' || view === 'assignments') {
      if (!(await withinReadBudget(env, person.uid))) return reply(429, allowed, { error: 'often' })
    } else if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `review-read:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
  } else return reply(404, allowed, { error: 'unknown' })

  const asked = request.method === 'POST' ? await readChange(request) : undefined
  if (typeof asked === 'string') return reply(400, allowed, { error: asked })
  const chat = env.CHAT_REVIEWS
  const domain = access.record.teamDomain
  const internal = chat && !access.record.personalTeam && chat.supports(domain) && access.who.hd === domain && !person.external && env.REVIEW_WRITES
  if (asked?.action === 'notify') {
    if (!internal || !chat) return reply(403, allowed, { error: 'word' })
    const state = await chat.notify(access.record, person, asked).catch(() => null)
    return state ? reply(200, allowed, { state }) : reply(409, allowed, { error: 'none' })
  }
  if (asked?.action === 'chat-actions' || asked?.action === 'slack-actions') {
    const { who } = access
    if ((asked.action === 'chat-actions' ? !internal : !env.SLACK_INTERACTIONS || !env.SLACK_NOTIFY) || who.signInProvider !== 'google.com' ||
      !who.authTime || !signInIsFresh(who, now)) return reply(403, allowed, { error: 'word' })
    person.actionAuthTime = who.authTime
    person.actionUntil = Math.min(now + 86400000, who.authTime * 1000 + TEAM_SESSION_MS)
  }
  if (person.external && (asked?.action === 'request' || asked?.action === 'replace')) return reply(403, allowed, { error: 'word' })
  // Keep errors from the store, including fragments of unreadable review data, out of request logs.
  const result = await env.RECORDS!.review(access.record, person, asked).catch(() => null)
  if (result === null) return reply(503, allowed, { error: 'unknown' })
  if (!result) return reply(403, allowed, { error: 'restricted' })
  if ('error' in result) {
    if (result.error === 'review-role') return reply(403, allowed, { error: 'word' })
    // A version that is not kept, a link made again under the id, or content that is not what was asked about: the link itself stays open.
    if (result.error === 'review-missing') return reply(409, allowed, { error: 'none' })
    if (result.error === 'review-exists') return reply(409, allowed, { error: 'review-exists' })
    return reply(400, allowed, result)
  }
  if ('reviews' in result) {
    for (const review of result.reviews) {
      if (!internal) {
        delete review.chatActions
        delete review.chatRevision
      } else if (result.canRequest && review.inHistory && access.record.access?.revision) {
        for (const one of review.reviewers) if (one.by.endsWith('@' + domain)) one.chatAvailable = true
      }
    }
  }
  if ('reviews' in result && (!env.SLACK_INTERACTIONS || !env.SLACK_NOTIFY || !env.REVIEW_WRITES)) {
    for (const review of result.reviews) delete review.slackActions
  }
  if (!asked && 'reviews' in result && new URL(request.url).searchParams.get('view') === 'assignments') {
    if (!result.canRequest) return reply(403, allowed, { error: 'word' })
    // The address being checked stays in the browser. Only an undecided, retained version needs a handover.
    const assignments = result.reviews.flatMap(review => review.inHistory
      ? review.reviewers.filter(r => !r.decision).map(r => ({ version: review.version, email: r.by }))
      : [])
    return reply(200, allowed, { assignments })
  }
  if (!asked && 'reviews' in result && new URL(request.url).searchParams.get('view') === 'standing') {
    const current = result.reviews.find(review => review.version === result.version)
    const reviewers = current?.reviewers ?? []
    return reply(200, allowed, {
      linkMadeAt: result.linkMadeAt, version: result.version, outcome: current?.outcome ?? 'unrequested',
      total: reviewers.length, approved: reviewers.filter(r => r.decision?.outcome === 'approve').length,
      changes: reviewers.filter(r => r.decision?.outcome === 'changes').length,
      // Match the full review's visibility. A recorded vote survives later access changes.
      ...(result.canRequest && reviewers.some(r => !r.decision) ? {
        missingAccess: reviewers.filter(r => !r.decision && r.canOpen === false).length,
      } : {}),
      lastApproved: result.approved?.version ?? null,
    })
  }
  return reply(asked?.action === 'request' ? 201 : 200, allowed, result)
}

/**
 * Lists the versions that wait for the caller's decision, the newest request first. Each link is opened as the caller
 * would open it, so one that stopped, was made again, or is closed to them now is left out. A wait that cannot be read
 * fails the whole answer rather than look like an empty list.
 */
export async function reviewsWaiting(request: Request, env: Env, allowed: Allowed, now: number): Promise<Response> {
  const who = env.RECORDS ? await signInForTeam(request, env, now) : null
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (!who.hd && !(isPersonalAccount(who) && signInIsFresh(who, now))) return reply(403, allowed, { error: 'team' })
  const records = env.RECORDS!
  const person = verifiedPerson(who)
  if (!person.email) return reply(403, allowed, { error: 'word' })
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `reviews:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })

  async function waitingOn(id: string, versions: ReadonlySet<number>): Promise<WaitingReview[]> {
    const record = await records.get(id, 'summary')
    if (!record || !(await mayOpen(records, record, who as Who, now, true))) return []
    const state = await records.review(record, externalReader(record, who as Who, now) ? { ...person, external: true } : person)
    if (!state || !('reviews' in state)) return []
    return state.reviews.flatMap((one) => (versions.has(one.version) && one.canDecide && one.mine === null
      ? [{ id, title: record.title, version: one.version, latestVersion: state.version, askedBy: one.askedBy, askedAt: one.askedAt, note: one.note }] : []))
  }
  try {
    // Use the existing waitingFor index. The first request for each link bounds the date of every version on it.
    const candidates = await records.reviewsWaitingFor(person.email)
    candidates.sort((a, b) => b.askedAt.localeCompare(a.askedAt))
    const byLink = new Map<string, { newest: string; versions: Set<number> }>()
    for (const { id, version, askedAt } of candidates) {
      const group = byLink.get(id) ?? { newest: askedAt, versions: new Set<number>() }
      group.versions.add(version)
      byLink.set(id, group)
    }
    const waiting: WaitingReview[] = []
    const links = [...byLink]
    for (let start = 0; start < links.length; start += LINKS_PER_BATCH) {
      const batch = links.slice(start, start + LINKS_PER_BATCH)
      const results = await Promise.all(batch.map(([id, group]) => waitingOn(id, group.versions)))
      for (const reviews of results) waiting.push(...reviews)
      waiting.sort((a, b) => b.askedAt.localeCompare(a.askedAt))
      // An older version on a checked link may still be displaced. Keep one extra accessible review to prove "more".
      if (waiting.length > QUEUE_LIMIT) {
        waiting.length = QUEUE_LIMIT + 1
        const next = links[start + LINKS_PER_BATCH]
        if (!next || next[1].newest <= waiting[QUEUE_LIMIT - 1]!.askedAt) break
      }
    }
    const queue: ReviewQueue = { waiting: waiting.slice(0, QUEUE_LIMIT), more: waiting.length > QUEUE_LIMIT }
    return reply(200, allowed, queue)
  } catch {
    // The error of the store can hold private words, and names the index a project was not given yet.
    return reply(503, allowed, { error: 'unknown' })
  }
}
