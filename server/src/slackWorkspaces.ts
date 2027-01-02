import type { ShareDb, ShareTransaction } from './shareDb.ts'
import type { LinkIdentity, ShareRecord } from './records.ts'
import type { SlackInstall } from './slackProvider.ts'
import { isLive, isSameOwner, readJson } from './shareDocs.ts'
import { readSlack, readSlackPending, SLACK_CONNECT_FOR, slackScopes, type SlackInstallation } from './slackRules.ts'

const bytes = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0))
const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value))
const text = new TextEncoder()
const lifetime = 30 * 86400_000
type Grant = { id: string; teamId: string; teamName: string; previews: boolean; token: string }
type Settings = { appId: string; pairs?: string; selfService?: boolean; key: string; previews?: boolean }
export type SlackWorkspaces = ReturnType<typeof slackWorkspaces>

const SLACK_TEAM_ID = /^T[A-Z0-9]{2,63}$/
const hasSameScopes = (a: string[], b: string[]) => a.length === b.length && b.every(scope => a.includes(scope))

/** Constant-time equality for opaque Slack tokens without Node-only imports. */
async function sameToken(a: string, b: string) {
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', text.encode(a)),
    crypto.subtle.digest('SHA-256', text.encode(b)),
  ])
  const ba = new Uint8Array(da)
  const bb = new Uint8Array(db)
  let diff = a.length ^ b.length
  for (let i = 0; i < ba.length; i++) diff |= ba[i]! ^ bb[i]!
  return diff === 0
}

/** The operator invites verified Workspace domains. Neither the browser nor an email suffix chooses the Slack team. */
function invited(pairs: string) {
  const teams = new Map<string, string>()
  for (const pair of pairs.split(',')) {
    const [, domain, team] = /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)=(T[A-Z0-9]{2,63})$/.exec(pair.trim()) ?? []
    if (!domain || !team || teams.has(domain) || [...teams.values()].includes(team)) throw new Error('Invalid Slack workspace mapping')
    teams.set(domain, team)
  }
  return teams
}

export function slackWorkspaces(db: ShareDb, settings: Settings, clock: () => Date = () => new Date()) {
  if (settings.pairs !== undefined && settings.selfService === true) throw new Error('Cannot combine Slack pilot allowlist with self-service mode')
  const selfService = settings.pairs === undefined && settings.selfService === true
  if (!selfService && settings.pairs === undefined) throw new Error('Invalid Slack workspace mapping')
  const scopes = slackScopes(selfService ? false : settings.previews)
  const teams = selfService ? null : invited(settings.pairs ?? '')
  const app = settings.appId
  if (!/^A[A-Z0-9]{2,63}$/.test(app) || !/^[A-Za-z0-9+/]{43}=$/.test(settings.key)) throw new Error('Invalid Slack app or token key')
  const key = crypto.subtle.importKey('raw', bytes(settings.key), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const teamFor = (link: LinkIdentity) =>
    teams && link.mode === 'team' && !link.personalTeam && link.teamDomain ? teams.get(link.teamDomain) : undefined
  const doc = (team: string) => db.collection('slackWorkspaces').doc(app + '-' + team)
  const legacyContext = (domain: string, team: string, id: string, until: number) =>
    text.encode(JSON.stringify([app, domain, team, id, until]))
  const sharedContext = (team: string, id: string, until: number) =>
    text.encode(JSON.stringify([2, app, team, id, until]))

  async function decryptRow(data: Record<string, unknown>, teamId: string, domain: string | undefined, now: Date): Promise<Grant | null> {
    if (data.app !== app || data.teamId !== teamId) return null
    const { id, teamName, iv, ciphertext, until } = data
    if (typeof id !== 'string' || typeof teamName !== 'string' || typeof iv !== 'string' || typeof ciphertext !== 'string' ||
      typeof until !== 'number' || !Number.isSafeInteger(until) || until <= now.getTime()) return null
    let additionalData: Uint8Array<ArrayBuffer>
    if (selfService) {
      // Self-service reads only v2 shared app/team credentials; legacy domain-bound rows require explicit reconnect.
      if (data.version !== 2) return null
      additionalData = sharedContext(teamId, id, until)
    } else {
      if (data.version !== undefined || !domain || data.domain !== domain) return null
      additionalData = legacyContext(domain, teamId, id, until)
    }
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv), additionalData }, await key, bytes(ciphertext))
      return { id, teamId, teamName, previews: !selfService && data.previews === true, token: new TextDecoder().decode(plain) }
    } catch {
      return null
    }
  }

  /** Validate the binding and lifetime on both the claim and the final transaction before delivery. */
  async function read(link: LinkIdentity & { slack?: SlackInstallation | null }, now: Date, tx?: ShareTransaction): Promise<Grant | null> {
    if (link.mode !== 'team' || link.personalTeam || !link.teamDomain) return null
    const teamId = selfService
      ? (link.slack && !link.slack.revoked && link.slack.grantId && SLACK_TEAM_ID.test(link.slack.teamId) ? link.slack.teamId : undefined)
      : teamFor(link)
    if (!teamId) return null
    const ref = doc(teamId)
    const data = (await (tx ? tx.get(ref) : ref.get())).data?.()
    if (!data) return null
    const grant = await decryptRow(data, teamId, link.teamDomain, now)
    if (!grant) return null
    if (selfService && link.slack?.grantId !== grant.id) return null
    return grant
  }

  function binding(grant: Grant, by: string, now: Date): SlackInstallation {
    return { id: crypto.randomUUID(), grantId: grant.id, teamId: grant.teamId, teamName: grant.teamName,
      scopes: slackScopes(grant.previews), by, at: now.toISOString() }
  }

  /** Install and bind the link atomically. Live grants are never silently replaced with a different token or scope set. */
  async function install(tx: ShareTransaction, link: LinkIdentity, bot: SlackInstall, now: Date, started: string) {
    if (link.mode !== 'team' || link.personalTeam || !link.teamDomain || !SLACK_TEAM_ID.test(bot.teamId) || !hasSameScopes(bot.scopes, scopes)) return null
    if (!selfService && teamFor(link) !== bot.teamId) return null
    const startedSec = Math.floor(Date.parse(started) / 1000)
    const existing = (await tx.get(doc(bot.teamId))).data?.()
    // Fail closed on same-second revocation/start ambiguity as well as revocations after start.
    if (existing && typeof existing.revokedAt === 'number' && existing.revokedAt >= startedSec) return null
    if (existing && typeof existing.until === 'number' && existing.until > now.getTime()) {
      if (!selfService) return null
      // In self-service mode, reuse the existing grantId and original expiry only when token and scopes match exactly.
      const existingScopes = Array.isArray(existing.scopes) && existing.scopes.every(s => typeof s === 'string') ? existing.scopes as string[] : null
      if (!existingScopes || !hasSameScopes(existingScopes, scopes)) return null
      const live = await decryptRow(existing, bot.teamId, undefined, now)
      if (!live || !await sameToken(live.token, bot.token)) return null
      return binding({ ...bot, id: live.id, previews: false }, link.ownerUid, now)
    }
    const id = crypto.randomUUID()
    const until = now.getTime() + lifetime
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const additionalData = selfService ? sharedContext(bot.teamId, id, until) : legacyContext(link.teamDomain, bot.teamId, id, until)
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await key, text.encode(bot.token))
    await tx.set(doc(bot.teamId), selfService
      ? { version: 2, app, id, teamId: bot.teamId, teamName: bot.teamName, previews: false, scopes: [...scopes],
          ciphertext: encode(new Uint8Array(encrypted)), iv: encode(iv), installedAt: now.getTime(), until, expiresAt: new Date(until) }
      : { app, id, domain: link.teamDomain, teamId: bot.teamId, teamName: bot.teamName,
          previews: !!settings.previews, ciphertext: encode(new Uint8Array(encrypted)), iv: encode(iv), installedAt: now.getTime(), until, expiresAt: new Date(until) })
    return binding({ ...bot, id, previews: !selfService && !!settings.previews }, link.ownerUid, now)
  }

  /** The caller verified this owner's membership using this exact grant before starting the transaction. */
  async function attach(link: ShareRecord, grant: Grant, state: string) {
    if (selfService) return false
    return db.runTransaction(async tx => {
      const ref = db.collection('shares').doc(link.id)
      const row = (await tx.get(ref)).data?.()
      const now = clock()
      if (!row || !isSameOwner(row, link) || !isLive(row, now) || readSlackPending(readJson(row.slackPending))?.finishId !== state ||
        readSlack(readJson(row.slack))?.id !== link.slack?.id) return false
      const current = await read(link, now, tx)
      if (!current || current.id !== grant.id) return false
      await tx.update(ref, { slackPending: db.deleteField, slack: JSON.stringify(binding(current, link.ownerUid, now)) })
      return true
    })
  }

  /** A delayed event for a previous installation cannot remove a newer one; same-second ties fail closed. */
  async function remove(team: string, reason: { grantId: string } | { eventTime: number }) {
    if (!SLACK_TEAM_ID.test(team)) return
    if (teams && ![...teams.values()].includes(team)) return
    await db.runTransaction(async tx => {
      const ref = doc(team)
      const row = (await tx.get(ref)).data?.()
      if ('grantId' in reason && row?.id !== reason.grantId) return
      const revokedAt = 'eventTime' in reason ? reason.eventTime : Math.floor(clock().getTime() / 1000)
      if (row && ((typeof row.installedAt === 'number' && Math.floor(row.installedAt / 1000) > revokedAt) ||
        (typeof row.revokedAt === 'number' && row.revokedAt >= revokedAt))) return
      // Remove the credential, retaining only a cutoff for callbacks already in flight (even when no row existed yet).
      await tx.set(ref, { revokedAt, expiresAt: new Date(clock().getTime() + SLACK_CONNECT_FOR) })
    })
  }
  return { app, scopes, selfService, teamFor, install, read, attach, remove }
}
