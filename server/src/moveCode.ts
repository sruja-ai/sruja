import { createHash } from 'node:crypto'
import type { ShareRecord } from './records.ts'

/** Returns the code an operator confirms a move with. It is another one when the link was made again, or its owner or the account behind the address has changed. */
export const moveCode = (link: Pick<ShareRecord, 'ownerUid' | 'createdAt'>, uid: string): string =>
  createHash('sha256').update(JSON.stringify([link.createdAt.getTime(), link.ownerUid, uid])).digest('hex').slice(0, 12)

/** Whether an account confirmed this Workspace with the Google account linked to it now. False when the Google account was changed since. */
export function isConfirmedIn(domain: string, user: { providerData: { providerId: string; uid: string }[]; customClaims?: Record<string, unknown> }): boolean {
  const google = user.providerData.filter((one) => one.providerId === 'google.com')
  return google.length === 1 && user.customClaims?.hd === domain && user.customClaims.hdSub === google[0]!.uid
}
