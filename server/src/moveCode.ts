import { createHash } from 'node:crypto'
import type { ShareRecord } from './records.ts'

/** Returns the code an operator confirms a move with. It is another one when the link was made again, or its owner or the account behind the address has changed. */
export const moveCode = (link: Pick<ShareRecord, 'ownerUid' | 'createdAt'>, uid: string): string =>
  createHash('sha256').update(JSON.stringify([link.createdAt.getTime(), link.ownerUid, uid])).digest('hex').slice(0, 12)
