import { SHARE_ID } from './shareProtocol.ts'
import type { SlackFinishHandoff } from './linkSlack.ts'

const SLACK_STATE_SHAPE = /^[A-Za-z0-9_-]{16}\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/**
 * The connect a page's address was sent back with, `#slack-finish=1&link=<id>&code=<code>&state=<state>`, or null where the address
 * names none. A link of any other shape is not one, so nothing is asked of the service.
 */
export function slackFinishIn(hash: string): SlackFinishHandoff | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  if (asked.get('slack-finish') !== '1') return null
  const link = asked.get('link')
  const code = asked.get('code')
  const state = asked.get('state')
  if (!link || !SHARE_ID.test(link) || !code || code.length > 512 || !state || !SLACK_STATE_SHAPE.test(state) || !state.startsWith(`${link}.`)) return null
  return { link, code, state }
}
