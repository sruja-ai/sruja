import type { ShareDb } from './shareDb.ts'
import { slackEvents } from './slackEvents.ts'
import { slackWorkspaces } from './slackWorkspaces.ts'

/** A missing or invalid Slack scope setting must never enable plaintext storage or widen a pilot allowlist. */
export function slackPilot(db: ShareDb, env: Record<string, string | undefined>) {
  if (!env.SLACK_APP_ID && env.SLACK_NOTIFY !== 'true' && env.SLACK_ALL_WORKSPACES !== 'true') return undefined
  const origin = env.SLACK_CALLBACK_ORIGIN ?? ''
  const editor = env.APP_ORIGIN ?? 'https://app.sruja.ai'
  if (![origin, editor].every(value => URL.canParse(value) && value.startsWith('https://') && new URL(value).origin === value)) {
    throw new Error('Slack requires HTTPS service and editor origins')
  }
  // When SLACK_PILOT_WORKSPACES is present (even empty or invalid), never fall through to self-service.
  const hasPairs = env.SLACK_PILOT_WORKSPACES !== undefined
  const selfService = !hasPairs && env.SLACK_ALL_WORKSPACES === 'true'
  if (!hasPairs && !selfService) throw new Error('Invalid Slack workspace mapping')
  const workspaces = slackWorkspaces(db, {
    previews: !selfService && env.SLACK_PREVIEWS === 'true',
    appId: env.SLACK_APP_ID ?? '',
    ...(hasPairs ? { pairs: env.SLACK_PILOT_WORKSPACES } : { selfService: true }),
    key: env.SLACK_TOKEN_KEY ?? '',
  })
  const events = slackEvents(workspaces, env.SLACK_SIGNING_SECRET ?? '')
  return { workspaces, events }
}
