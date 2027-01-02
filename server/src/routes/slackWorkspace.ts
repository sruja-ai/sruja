import type { Allowed } from '../http.ts'
import { reply } from '../http.ts'
import type { ShareRecord, ShareStore } from '../records.ts'
import type { SlackProvider } from '../slackProvider.ts'
import type { SlackWorkspaces } from '../slackWorkspaces.ts'
import { slackRecipientOf, slackInstalledBy } from '../slackRules.ts'

/** Only an authenticated link owner can opt into a workspace already installed by a colleague. */
export async function attachWorkspace(workspaces: SlackWorkspaces, records: ShareStore, provider: SlackProvider,
  link: ShareRecord, email: string, allowed: Allowed, now: number) {
  if (workspaces.selfService) return reply(403, allowed, { error: 'word' })
  const grant = await workspaces.read(link, new Date(now))
  if (!grant || (link.slack?.grantId === grant.id && !link.slack.revoked && slackInstalledBy(link.slack, link.ownerUid))) {
    return reply(409, allowed, { error: 'slack-withdrawn' })
  }
  // Disconnect or a newer connect cancels an in-flight lookup. This marker cannot be an OAuth state.
  const state = 'attach-' + crypto.randomUUID()
  const reserved = await records.beginSlackConnect(link.id, link, { state, at: new Date(now).toISOString(), by: link.ownerUid, redirect: 'attach', finishId: state })
  if (reserved !== 'ok') return reply(409, allowed, { error: 'slack-withdrawn' })
  try {
    const found = await provider.lookupByEmail(grant.token, email).catch(() => ({ ok: false, reason: 'failed' } as const))
    if (!found.ok) {
      if (found.reason === 'revoked') await workspaces.remove(grant.teamId, { grantId: grant.id })
      if (found.reason === 'limited') return reply(429, allowed, { error: 'slack-limited' })
      return reply(409, allowed, { error: found.reason === 'revoked' ? 'slack-revoked' : found.reason === 'unmapped' ? 'slack-owner' : 'slack-refused' })
    }
    if (typeof slackRecipientOf(grant.teamId, email, found.user) === 'string') return reply(409, allowed, { error: 'slack-owner' })
    if (!await workspaces.attach(link, grant, state)) return reply(409, allowed, { error: 'slack-withdrawn' })
    return reply(200, allowed, { connected: true, workspace: { id: grant.teamId, name: grant.teamName, at: new Date(now).toISOString() } })
  } finally {
    await records.clearSlackPending(link.id, link, state).catch(() => {})
  }
}
