import type { ShareDb } from './shareDb.ts'
import { slackEvents } from './slackEvents.ts'
import { slackWorkspaces } from './slackWorkspaces.ts'

/** A missing pilot setting must never enable per-link plaintext storage on the hosted service. */
export function slackPilot(db: ShareDb, env: Record<string, string | undefined>) {
  if (!env.SLACK_APP_ID && env.SLACK_NOTIFY !== 'true') return undefined
  const origin = env.SLACK_CALLBACK_ORIGIN ?? ''
  const editor = env.APP_ORIGIN ?? 'https://app.sruja.ai'
  if (![origin, editor].every(value => URL.canParse(value) && value.startsWith('https://') && new URL(value).origin === value)) {
    throw new Error('Slack requires HTTPS service and editor origins')
  }
  const workspaces = slackWorkspaces(db, {
    previews: env.SLACK_PREVIEWS === 'true',
    appId: env.SLACK_APP_ID ?? '', pairs: env.SLACK_PILOT_WORKSPACES ?? '', key: env.SLACK_TOKEN_KEY ?? '',
  })
  const events = slackEvents(workspaces, env.SLACK_SIGNING_SECRET ?? '')
  return { workspaces, events }
}
