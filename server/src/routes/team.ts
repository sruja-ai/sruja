import { PERSONAL_LINK_LIMIT, VERSION_HEADER, SHARE_MAX_BYTES } from '../../../src/io/shareProtocol.ts'
import type { Audience } from '../../../src/io/linkAccess.ts'
import { DAY, counted, readToLimit, reply, type Allowed, type Who } from '../http.ts'
import { hookHostOk, hookMessage, hostOf, landingOf, noticeLink } from '../words.ts'
import type { Landing, LinkIdentity, OwnerWrite, ShareRecord, TeamPublish } from '../records.ts'
import type { Env } from '../service.ts'
import { changeAccess, initialWorkspaceAccess, mayPublish, workspaceWide } from '../accessRules.ts'
import { matchesTeam, mayOpen, signInForTeam, signInIsFresh, verifiedPerson } from './reader.ts'
import { belongsTo } from '../shareDocs.ts'

/*
 * The team routes: the head, the version history, one version, watching, the chat channels, the open link and the
 * publish behind one team link. Every route admits a caller the same way before its own work.
 */

const isAudience = (value: unknown): value is Audience => value === 'workspace' || value === 'named'

/** How many chat channels one team link may be told on. */
const HOOK_LIMIT = 3

export { signInForTeam } from './reader.ts'

/** Who a team route admits, with the record it was admitted to, or the answer to give instead. */
type TeamAccess = { record: ShareRecord; who: Who } | Response

/**
 * Checks what every team route requires before its own work: the sign-in is valid and fresh first, so an unverifiable
 * token is refused before the link is looked up and cannot say whether an id is in use. No token answers 404 like a
 * missing link. Only then does it check that the link exists and has not expired (the store TTL can lag by up to a
 * day), and that the caller's Workspace matches the link's. Returns the admitted record and caller, or the response to
 * send.
 */
export async function admitTeammate(request: Request, env: Env, record: ShareRecord | null, expired: boolean, at: number, allowed: Allowed): Promise<TeamAccess> {
  const who = await signInForTeam(request, env, at)
  if (who === 'refused') return reply(401, allowed, { error: 'word' })
  if (who === null) return reply(404, allowed, { error: 'none' })
  if (!record || record.mode !== 'team') return reply(404, allowed, { error: 'none' })
  if (expired) return reply(404, allowed, { error: 'none' })
  if (!matchesTeam(record, who, at)) return reply(403, allowed, { error: 'team' })
  if (!(await mayOpen(env.RECORDS!, record, who, at))) return reply(403, allowed, { error: 'restricted' })
  return { record, who }
}

/**
 * Like `admitTeammate`, but also answers no token with 401 and someone from outside the link's Workspace as if the
 * link did not exist, so that they cannot tell which ids are in use.
 */
export async function admitWithoutTelling(request: Request, env: Env, record: ShareRecord | null, expired: boolean, at: number, allowed: Allowed): Promise<TeamAccess> {
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (!who.hd && !record?.personalTeam) return reply(403, allowed, { error: 'team' })
  if (!record || expired || record.mode !== 'team' || !matchesTeam(record, who, at)) return reply(404, allowed, { error: 'none' })
  if (!(await mayOpen(env.RECORDS!, record, who, at))) return reply(403, allowed, { error: 'restricted' })
  return { record, who }
}

/** Like `admitTeammate`, but requires the caller to be the link's owner. */
export async function admitOwner(request: Request, env: Env, record: ShareRecord | null, expired: boolean, at: number, allowed: Allowed): Promise<TeamAccess> {
  if (!record) return reply(404, allowed, { error: 'none' })
  if (expired) return reply(404, allowed, { error: 'none' })
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (who.uid !== record.ownerUid) return reply(403, allowed, { error: 'word' })
  return { record, who }
}

/** The answer when the link stopped, or moved to another owner, after its owner was let in. */
export const ownerWriteRefusal = (outcome: Exclude<OwnerWrite, 'ok'>, allowed: Allowed): Response =>
  outcome === 'gone' ? reply(404, allowed, { error: 'none' }) : reply(403, allowed, { error: 'word' })

// The current version without its diagram.
export async function teamHead(request: Request, env: Env, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  return reply(200, allowed, {
    version: access.record.version ?? 1,
    publishedAt: access.record.publishedAt?.toISOString() ?? '',
    note: access.record.note ?? '',
    ...(access.record.landing !== undefined ? { landing: access.record.landing } : {}),
  })
}

// The whole history of a team link: when each version was published, by whom, and what it said — never a diagram body.
export async function teamVersions(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  // A publish after this snapshot could have followed a revocation.
  const history = (await env.RECORDS!.versions(name, access.record)).filter((one) => one.n <= (access.record.version ?? 1))
  return reply(200, allowed, {
    versions: history.map((version) => ({
      n: version.n,
      publishedAt: version.publishedAt.toISOString(),
      publishedBy: version.publishedBy,
      note: version.note,
      summary: version.summary,
      ...(version.landing !== undefined ? { landing: version.landing } : {}),
    })),
  })
}

// One version as it was published. A number that was never kept is a version that is not there, like the link itself.
export async function teamOneVersion(request: Request, env: Env, name: string, old: number, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  if (old > (access.record.version ?? 1)) return reply(404, allowed, { error: 'none' })
  const published = (await env.RECORDS!.versions(name, access.record)).find((version) => version.n === old)
  // A version number the service never stored is answered as missing, like the link itself.
  if (!published) return reply(404, allowed, { error: 'none' })
  let diagram: unknown = null
  try {
    diagram = JSON.parse(published.diagramJson)
  } catch {
    return reply(503, allowed, { error: 'unknown' })
  }
  return reply(200, allowed, {
    diagram,
    version: published.n,
    note: published.note,
    publishedAt: published.publishedAt.toISOString(),
    publishedBy: published.publishedBy,
    summary: published.summary,
    ...(published.landing !== undefined ? { landing: published.landing } : {}),
  })
}

// Watch changes recheck access in the transaction, including when the caller stops watching.
export async function teamWatch(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  const { who } = access
  if (request.method === 'PUT') {
    // A watcher starts out having seen the version there is now, and their doc carries the expiry the link has
    // at this moment, so it goes when the link goes; watching again picks up the link's newer life.
    const watched = await env.RECORDS!.watch(name, access.record, { uid: who.uid, since: new Date(now()), lastSeenVersion: access.record.version ?? 1, expiresAt: access.record.expiresAt })
    return watched ? reply(200, allowed, { watching: true }) : reply(403, allowed, { error: 'restricted' })
  }
  const stopped = await env.RECORDS!.unwatch(name, who.uid, access.record)
  return stopped ? reply(204, allowed) : reply(403, allowed, { error: 'restricted' })
}

// Only the owner can manage channels. A restricted link may still have old channels to inspect or delete.
export async function teamHooks(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number, sub: string | undefined, hookN: number | null): Promise<Response | null> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  const { record: link, who } = access
  if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
  const records = env.RECORDS!

  if ((request.method === 'PUT' || request.method === 'POST') && !workspaceWide(link)) return reply(403, allowed, { error: 'private-channel' })
  if (sub === 'hooks' && request.method === 'PUT') {
    // A webhook url is a line or two; anything longer is not one.
    const body = await readToLimit(request, 2048)
    if (!body.ok) return reply(400, allowed, { error: 'word' })
    let url = ''
    try {
      url = String((JSON.parse(new TextDecoder().decode(body.bytes)) as { url?: unknown }).url ?? '')
    } catch {
      return reply(400, allowed, { error: 'word' })
    }
    // The host is checked before anything is kept or asked of it: a channel is one that was named, or it is not.
    if (!hookHostOk(url)) return reply(400, allowed, { error: 'word' })
    const told = await records.hooks(name, link)
    if (told.length >= HOOK_LIMIT) return reply(400, allowed, { error: 'hooks' })
    const n = told.reduce((top, one) => Math.max(top, one.n), 0) + 1
    // The channel doc carries the expiry the link has at this moment, so a stopped link leaves no channel behind
    // for the TTL policy to trip over later.
    const outcome = await records.putHook(name, link, { n, url, failures: 0, disabled: false, createdAt: new Date(now()), expiresAt: link.expiresAt })
    if (outcome === 'restricted') return reply(403, allowed, { error: 'private-channel' })
    if (outcome !== 'ok') return ownerWriteRefusal(outcome, allowed)
    return reply(201, allowed, { n, host: hostOf(url), last4: url.slice(-4) })
  }

  if (sub === 'hooks' && request.method === 'GET') {
    const kept = await records.hooks(name, link)
    return reply(200, allowed, {
      hooks: kept.map((one) => ({ n: one.n, host: hostOf(one.url), last4: one.url.slice(-4), failures: one.failures, disabled: one.disabled })),
    })
  }

  if (hookN !== null && request.method === 'DELETE') {
    const kept = (await records.hooks(name, link)).find((one) => one.n === hookN)
    // A number that was never kept is a channel that is not there, like the link itself.
    if (!kept) return reply(404, allowed, { error: 'none' })
    const outcome = await records.deleteHook(name, link, hookN)
    return outcome === 'ok' ? reply(204, allowed) : ownerWriteRefusal(outcome, allowed)
  }

  if (hookN !== null && request.method === 'POST') {
    // Like every other write, the test counts against how often one person may act.
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `hook-test:${who.uid}` })).success) return reply(429, allowed, { error: 'often' })
    const kept = (await records.hooks(name, link)).find((one) => one.n === hookN)
    if (!kept) return reply(404, allowed, { error: 'none' })
    const current = await records.get(name)
    if (!current || current.ownerUid !== who.uid || current.createdAt.getTime() !== link.createdAt.getTime()) return reply(403, allowed, { error: 'word' })
    if (!workspaceWide(current)) return reply(403, allowed, { error: 'private-channel' })
    const told = env.NOTIFY
      ? await env.NOTIFY.post(kept.url, `Test from Sruja. Updates to ${link.title} will be told here.`).catch(() => false)
      : false
    return told ? reply(200, allowed, { sent: true }) : reply(502, allowed, { error: 'hook' })
  }

  return null
}

// Return the diagram only after checking current access and updating the watch.
export async function teamOpen(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  let diagram: unknown = null
  try {
    diagram = JSON.parse(access.record.diagramJson ?? 'null')
  } catch {
    return reply(503, allowed, { error: 'unknown' })
  }
  // Opening the link counts the newest version as seen. The store says nothing for someone who does not watch it.
  const seen = await env.RECORDS!.setLastSeen(name, access.who.uid, access.record.version ?? 1, access.record)
  if (!seen) return reply(403, allowed, { error: 'restricted' })
  return reply(200, allowed, {
    diagram,
    ...(new URL(request.url).searchParams.get('view') === 'portfolio' ? { linkMadeAt: access.record.createdAt.toISOString() } : {}),
    expiresAt: access.record.expiresAt.toISOString(),
    mode: 'team',
    title: access.record.title,
    version: access.record.version ?? 1,
    publishedAt: access.record.publishedAt?.toISOString(),
    note: access.record.note,
    summary: access.record.summary,
  })
}

/**
 * Tells one link's chat channels that a new version is there. Each post is awaited here, in the promise the caller
 * let go, so the posts race nothing and hold nothing. A channel that misses three publishes in a row is switched off
 * until the owner looks at it; one that answers is counted as hearing from the start again. Never rejects: the caller
 * let this promise go, and one that nobody holds must not take the instance down.
 */
async function notifyHooks(env: Env, name: string, made: Pick<LinkIdentity, 'createdAt'>, notice: { title: string; version: number; by: string; note: string; summary: string; landing?: Landing }): Promise<void> {
  try {
    const records = env.RECORDS
    if (!records || !env.NOTIFY) return
    const link = noticeLink(env.APP_ORIGIN ?? 'https://sruja.ai', name, notice.landing)
    for (const hook of await records.hooks(name, made)) {
      if (hook.disabled) continue
      // A link can be restricted while an earlier channel is answering.
      const current = await records.get(name)
      if (!current || current.createdAt.getTime() !== made.createdAt.getTime() || !workspaceWide(current)) return
      const ok = await env.NOTIFY.post(hook.url, hookMessage({ ...notice, link })).catch(() => false)
      const failures = ok ? 0 : hook.failures + 1
      // The counting is written back only where the channel is still there: one removed while the post was on its
      // way must not be brought back, url and all. Gone stays gone, and the next link reads no channel.
      // A channel of a link made again under this id meanwhile is left as it is.
      await records.adjustIfKept({ name, sub: 'hooks', doc: String(hook.n) }, (data) =>
        belongsTo(made, data.linkMadeAt, data.createdAt) ? { ...data, failures, disabled: failures >= 3 } : data)
    }
  } catch {
    // The publish itself is already answered and safe; a fault here loses only the telling of it.
  }
}

/** Team create and update: the body is JSON the server can read. No word: the owner and the publishers they named are Firebase users. */
export async function putTeam(
  request: Request,
  env: Env,
  name: string,
  existing: ShareRecord | null,
  allowed: Allowed,
  at: number,
): Promise<Response> {
  if (!env.RECORDS) return reply(503, allowed, { error: 'setup' })
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  const personal = existing ? existing.personalTeam === true : !who.hd
  if (personal && !existing && !(who.personalGoogle && verifiedPerson(who).email && signInIsFresh(who, at))) return reply(403, allowed, { error: 'team' })
  if (existing && existing.mode === 'team' && !mayPublish(existing, who.uid, new Date(at))) return reply(403, allowed, { error: 'word' })
  if (existing && existing.mode !== 'team') return reply(400, allowed, { error: 'word' })
  // The link keeps its history, watchers and channels, and all of them belong to the Workspace it was made in. An owner
  // who has moved to another Workspace stops this link and makes a new one.
  if (existing && !matchesTeam(existing, who, at)) return reply(403, allowed, { error: 'team' })
  // Two people publishing at once must not silently lose one publish: the browser says what it last saw, and an
  // update that says nothing is refused the same way. A first make has nothing to lose. This check is the cheap
  // refusal; the transaction in the store re-reads the link and is the authority.
  if (existing?.mode === 'team' && request.headers.get(VERSION_HEADER) !== String(existing.version ?? 1)) {
    return reply(409, allowed, { error: 'version' })
  }
  // An update names the version it stands on. Without this, publishing to a link that has stopped would make a new one
  // under its address, open to the whole Workspace and owned by whoever published.
  if (!existing && request.headers.has(VERSION_HEADER)) return reply(404, allowed, { error: 'none' })
  // An anonymous share lives only in the bucket. Its id must not be taken over as a team link, or everyone holding
  // the old sealed link would be locked out of it.
  const sealed = await env.SHARES.head(name)
  if (sealed) return reply(403, allowed, { error: 'word' })

  const from = env.clientAddress(request)
  const countedAs = [`uid:${who.uid}`, counted(from)]
  if (env.UPLOADS) {
    for (const key of countedAs) {
      if (!(await env.UPLOADS.limit({ key })).success) return reply(429, allowed, { error: 'often' })
    }
  }

  // Bounds what one account stores. First publishes at the same moment can end slightly over; the upload limit bounds that.
  if (personal && !existing) {
    const live = (await env.RECORDS.listFor(who.uid)).filter((link) => link.personalTeam && link.expiresAt.getTime() > at)
    if (live.length >= PERSONAL_LINK_LIMIT) return reply(409, allowed, { error: 'links-full' })
  }

  const payload = await readToLimit(request)
  if (!payload.ok) return reply(payload.reason === 'size' ? 413 : 400, allowed, { error: payload.reason })

  let body: { audience?: unknown; title?: string; days?: number; diagram?: unknown; note?: string; summary?: string; landing?: unknown } = {}
  try {
    body = JSON.parse(new TextDecoder().decode(payload.bytes)) as typeof body
  } catch {
    return reply(400, allowed, { error: 'word' })
  }
  // A first publish chooses the audience. An update changes nothing about it: it says which one its publisher was shown.
  // Services before that refused an audience on an update, so one of them never publishes to people the page did not name.
  if (personal && !existing) {
    // Older servers reject this audience. A personal account must request it explicitly.
    if (body?.audience !== 'personal') return reply(403, allowed, { error: 'team' })
    body.audience = 'named'
  }
  if (!body || (body.audience !== undefined && !isAudience(body.audience))) return reply(400, allowed, { error: 'word' })
  const diagramJson = JSON.stringify(body.diagram ?? null)
  if (diagramJson.length > SHARE_MAX_BYTES) return reply(413, allowed, { error: 'size' })

  const wanted = body.days === 30 || body.days === 90 || body.days === 365 ? body.days : null
  // How long the link works is the owner's to choose. A publish by someone else renews it for as long as it was.
  const isOwner = !existing || existing.ownerUid === who.uid
  const days = (isOwner ? wanted : null) ?? existing?.days ?? 90
  const madeAt = at
  const expiresAt = new Date(madeAt + days * DAY)
  // Every successful put is a publish: the link keeps the newest version's number, and the history keeps its body.
  // The version this publish stands on is what the link carries now — a link made before versions were kept counts
  // as its first — and nothing at all for a first make.
  const previousN = existing ? existing.version ?? 1 : null
  const version = previousN === null ? 1 : previousN + 1
  // A note is one line; a summary is at most twenty lines of about a hundred characters. The summary is kept as it
  // was sent: its size is already bounded by the link's own body cap, which the size check above refuses past, so
  // cutting it here would only lose changes the watchers were told about.
  const note = String(body.note ?? '').slice(0, 140)
  const summary = String(body.summary ?? '')
  // A first make keeps no landing; updates keep a validated landing when one is sent.
  const landing = existing ? landingOf(body.landing) : undefined
  const publishedAt = new Date(madeAt)
  // A title left empty by an update — a reopened sheet can send none of its own — keeps the one the link already
  // carries, rather than wiping it; a first make has nothing to keep and takes what was sent.
  const sent = String(body.title ?? '').slice(0, 200)
  const title = existing && sent === '' ? existing.title : sent
  // A link made before this change has its drawing on the record and no history under it: the history is given that
  // drawing as a version-1 baseline first, so the first numbered update is a change from something the watchers can
  // open and a watcher who saw the link as version 1 sees the update as new.
  const baseline = existing && existing.version === undefined
    ? { n: 1, diagramJson: existing.diagramJson ?? 'null', note: '', summary: '', publishedAt: existing.updatedAt, publishedBy: '', expiresAt }
    : undefined
  const record: TeamPublish = {
    ownerUid: existing?.ownerUid ?? who.uid,
    mode: 'team',
    title,
    ...(personal ? { personalTeam: true } : { teamDomain: who.hd }),
    days,
    diagramJson,
    version,
    note,
    summary,
    ...(landing !== undefined ? { landing } : {}),
    publishedAt,
    createdAt: existing?.createdAt ?? new Date(madeAt),
    updatedAt: new Date(madeAt),
    expiresAt,
    publishedBy: who.email ?? '',
    publisherUid: who.uid,
  }
  if (!existing && body.audience === 'named') {
    const person = verifiedPerson(who)
    if (!person.email) return reply(400, allowed, { error: 'word' })
    const initial = changeAccess(record, person, { action: 'set-audience', audience: 'named' }, at)
    if (!initial.ok) return reply(400, allowed, { error: 'word' })
    record.access = initial.access
  } else if (!existing) {
    record.access = initialWorkspaceAccess()
  }
  // The link doc, its version doc and the one prune land in one transaction, which re-reads the link inside itself:
  // two publishes standing on the same version cannot both go through, and the one that finds the version moved is
  // answered 409, the same as the cheap If-Match check above says.
  const published = await env.RECORDS.publishVersion(name, record, previousN, 20, baseline, existing ? body.audience : undefined, env.DEPENDANTS)
  if (published === 'refused') return reply(403, allowed, { error: 'word' })
  if (published === 'stale') return reply(409, allowed, { error: 'version' })
  if (published === 'gone') return reply(404, allowed, { error: 'none' })
  if (published === 'audience') return reply(409, allowed, { error: 'audience' })
  // The maker watches their own link from the first publish, and every publish of their own counts as seen at once.
  // After they stop watching, the last-seen write says nothing, so a publish does not put them back.
  if (!existing) {
    // The owner's watcher doc carries the same expiry the publish just set, like every doc under the link.
    await env.RECORDS.watch(name, record, { uid: who.uid, since: publishedAt, lastSeenVersion: version, expiresAt })
  }
  await env.RECORDS.setLastSeen(name, who.uid, version, record)
  const answer = reply(existing ? 200 : 201, allowed, { id: name, expiresAt: expiresAt.toISOString(), mode: 'team', version })
  // The channels are told of a real update only, after the reply is built and in a promise nothing waits for: a slow
  // or dead webhook never holds the save. A first make tells nobody — a channel is wired to a link that is there.
  if (existing && published === 'ok') void notifyHooks(env, name, existing, { title, version, by: who.email ?? '', note, summary, landing })
  return answer
}
