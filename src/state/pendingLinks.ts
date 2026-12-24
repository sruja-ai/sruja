import { isRecord, isText } from '../model/guards.ts'
import { SHARE_ID } from '../io/shareProtocol.ts'
import type { StorageLike } from '../io/storage.ts'

/** Where the team links this browser asked for and has no answer about are kept, so that a reload does not lose them. */
const PENDING_LINKS_KEY = 'sruja:pendingLinks'

/** A team link asked for whose answer has not come. */
type PendingLink = { id: string; uid: string; title: string }

/** The links asked for in this page, also where the browser keeps nothing. */
const askedHere = new Map<string, PendingLink>()
/** Those of them whose request is still waiting for its answer. */
const awaited = new Set<string>()

function readPending(storage: StorageLike): PendingLink[] {
  try {
    const kept: unknown = JSON.parse(storage.getItem(PENDING_LINKS_KEY) ?? '[]')
    if (!Array.isArray(kept)) return []
    return kept.flatMap((one: unknown) => isRecord(one) && isText(one.id) && SHARE_ID.test(one.id) && isText(one.uid)
      ? [{ id: one.id, uid: one.uid, title: isText(one.title) ? one.title : '' }]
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

/** Keeps a link as asked for, from before the request is sent. */
export function awaitPendingLink(link: PendingLink, storage: StorageLike): void {
  askedHere.set(link.id, link)
  awaited.add(link.id)
  writePending([...readPending(storage), link], storage)
}

/** Says that the request for a link has ended without an answer. The link stays kept until it is settled. */
export function endPendingWait(id: string): void {
  awaited.delete(id)
}

export function forgetPendingLink(id: string, storage: StorageLike): void {
  askedHere.delete(id)
  awaited.delete(id)
  writePending(readPending(storage).filter((link) => link.id !== id), storage)
}

/**
 * The links this account asked for without an answer that this page is not waiting for. One another tab still waits for is
 * among them, since it cannot be told from one lost in a reload.
 */
export function lostLinksOf(uid: string, storage: StorageLike): PendingLink[] {
  const links = new Map([...readPending(storage), ...askedHere.values()].map((link) => [link.id, link]))
  return [...links.values()].filter((link) => link.uid === uid && !awaited.has(link.id))
}
