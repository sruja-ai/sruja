import type { ShareSheet } from './share.ts'
import type { LinkAccessState } from './useLinkAccess.ts'

export const PUBLISH_ACCESS_LOST = 'You can no longer publish to this team link. Your copy and its changes are still here.'

/**
 * Returns the Publish sheet as the last answer about access leaves it. The service can say that this account may no
 * longer publish before anyone presses Publish. `hasBase` is false once the version to publish on was dropped, which
 * happens when the account may no longer open the link.
 */
export function withPublishAccess(sheet: ShareSheet, state: LinkAccessState | undefined, hasBase: boolean): ShareSheet {
  if (!state || state.busy || !sheet.team || sheet.team.accessLost) return sheet
  const part = state.access?.part
  const mayPublish = part === undefined ? hasBase : part === 'owner' || part === 'publisher'
  if (mayPublish) return sheet
  return { ...sheet, team: { ...sheet.team, accessLost: true, publishing: false, conflict: false, summary: null }, trouble: PUBLISH_ACCESS_LOST }
}
