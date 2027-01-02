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
type Settings = { appId: string; pairs: string; key: string; previews?: boolean }
export type SlackWorkspaces = ReturnType<typeof slackWorkspaces>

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
  const scopes = slackScopes(settings.previews)
  const teams = invited(settings.pairs)
  const app = settings.appId
  if (!/^A[A-Z0-9]{2,63}$/.test(app) || !/^[A-Za-z0-9+/]{43}=$/.test(settings.key)) throw new Error('Invalid Slack app or token key')
  const key = crypto.subtle.importKey('raw', bytes(settings.key), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const teamFor = (link: LinkIdentity) => link.mode === 'team' && !link.personalTeam && link.teamDomain ? teams.get(link.teamDomain) : undefined
  const doc = (team: string) => db.collection('slackWorkspaces').doc(app + '-' + team)
  const context = (domain: string, team: string, id: string, until: number) =>
    text.encode(JSON.stringify([app, domain, team, id, until]))

  /** Validate the binding and lifetime on both the claim and the final transaction before delivery. */
  async function read(link: LinkIdentity, now: Date, tx?: ShareTransaction): Promise<Grant | null> {
    const teamId = teamFor(link)
    if (!teamId || !link.teamDomain) return null
    const ref = doc(teamId)
    const data = (await (tx ? tx.get(ref) : ref.get())).data?.()
    if (!data || data.domain !== link.teamDomain || data.teamId !== teamId || data.app !== app) return null
    const { id, teamName, iv, ciphertext, until } = data
    if (typeof id !== 'string' || typeof teamName !== 'string' || typeof iv !== 'string' || typeof ciphertext !== 'string' ||
      typeof until !== 'number' || !Number.isSafeInteger(until) || until <= now.getTime()) return null
    const additionalData = context(link.teamDomain, teamId, id, until)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv), additionalData }, await key, bytes(ciphertext))
    return { id, teamId, teamName, previews: data.previews === true, token: new TextDecoder().decode(plain) }
  }

  function binding(grant: Grant, by: string, now: Date): SlackInstallation {
    return { id: crypto.randomUUID(), grantId: grant.id, teamId: grant.teamId, teamName: grant.teamName,
      scopes: slackScopes(grant.previews), by, at: now.toISOString() }
  }

  /** Install and bind the first link atomically. Concurrent OAuth finishes cannot replace a live grant. */
  async function install(tx: ShareTransaction, link: LinkIdentity, bot: SlackInstall, now: Date, started: string) {
    if (!link.teamDomain || teamFor(link) !== bot.teamId || !scopes.every(scope => bot.scopes.includes(scope)) ||
      bot.scopes.length !== scopes.length) return null
    const existing = (await tx.get(doc(bot.teamId))).data?.()
    if (existing && ((typeof existing.until === 'number' && existing.until > now.getTime()) ||
      (typeof existing.revokedAt === 'number' && existing.revokedAt >= Math.floor(Date.parse(started) / 1000)))) return null
    const id = crypto.randomUUID()
    const until = now.getTime() + lifetime
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const additionalData = context(link.teamDomain, bot.teamId, id, until)
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await key, text.encode(bot.token))
    await tx.set(doc(bot.teamId), { app, id, domain: link.teamDomain, teamId: bot.teamId, teamName: bot.teamName,
      previews: !!settings.previews, ciphertext: encode(new Uint8Array(encrypted)), iv: encode(iv), installedAt: now.getTime(), until, expiresAt: new Date(until) })
    return binding({ ...bot, id, previews: !!settings.previews }, link.ownerUid, now)
  }

  /** The caller verified this owner's membership using this exact grant before starting the transaction. */
  async function attach(link: ShareRecord, grant: Grant, state: string) {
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

  /** A delayed event for a previous installation cannot remove a newer one. */
  async function remove(team: string, reason: { grantId: string } | { eventTime: number }) {
    if (![...teams.values()].includes(team)) return
    await db.runTransaction(async tx => {
      const ref = doc(team)
      const row = (await tx.get(ref)).data?.()
      if ('grantId' in reason && row?.id !== reason.grantId) return
      const revokedAt = 'eventTime' in reason ? reason.eventTime : Math.floor(clock().getTime() / 1000)
      if (row && ((typeof row.installedAt === 'number' && Math.floor(row.installedAt / 1000) > revokedAt) ||
        (typeof row.revokedAt === 'number' && row.revokedAt >= revokedAt))) return
      // Remove the credential, retaining only a cutoff for callbacks already in flight.
      await tx.set(ref, { revokedAt, expiresAt: new Date(clock().getTime() + SLACK_CONNECT_FOR) })
    })
  }
  return { app, scopes, teamFor, install, read, attach, remove }
}
