import { isRecord, isText } from '../model/guards.ts'
import { SHARE_ID } from '../io/shareProtocol.ts'
import type { StorageLike } from '../io/storage.ts'

/** Where the team links this browser asked for and has no answer about are kept, so that a reload does not lose them. */
const PENDING_LINKS_KEY = 'sruja:pendingLinks'

/** Longer than a request for a link waits for its answer. Until then, another tab may still be waiting. */
const ANSWER_DUE = 2 * 60_000

/** A team link asked for whose answer has not come. `isLost` says that nobody is waiting for it any more. */
type PendingLink = { id: string; uid: string; title: string; askedAt: number; isLost: boolean }

function readPending(storage: StorageLike): PendingLink[] {
  try {
    const kept: unknown = JSON.parse(storage.getItem(PENDING_LINKS_KEY) ?? '[]')
    if (!Array.isArray(kept)) return []
    return kept.flatMap((one: unknown) => isRecord(one) && isText(one.id) && SHARE_ID.test(one.id) && isText(one.uid)
      ? [{ id: one.id, uid: one.uid, title: isText(one.title) ? one.title : '', askedAt: typeof one.askedAt === 'number' ? one.askedAt : 0, isLost: one.isLost === true }]
      : [])
  } catch {
    return []
  }
}

function writePending(links: readonly PendingLink[], storage: StorageLike): void {
  try {
    storage.setItem(PENDING_LINKS_KEY, JSON.stringify(links))
  } catch {
    // A browser that keeps nothing forgets these on a reload, as it does the diagrams.
  }
}

/** Keeps a link as asked for, in place of what was kept of it. */
export function setPendingLink(link: PendingLink, storage: StorageLike): void {
  writePending([...readPending(storage).filter(({ id }) => id !== link.id), link], storage)
}

export function forgetPendingLink(id: string, storage: StorageLike): void {
  writePending(readPending(storage).filter((link) => link.id !== id), storage)
}

/** The links this account asked for that nobody is waiting for any more. */
export function lostLinksOf(uid: string, storage: StorageLike, now = Date.now()): PendingLink[] {
  return readPending(storage).filter((link) => link.uid === uid && (link.isLost || now - link.askedAt > ANSWER_DUE))
}
