import { tabStorage } from '../io/storage.ts'
import { isNumber, isRecord, isText } from '../model/guards.ts'
import { currentDraftOwner } from './discussionDrafts.ts'

/*
 * The discussions this person read, which they can come back to after the service has stopped holding their notices. The
 * service deletes a notice once it is read, so this store is the only memory of where a person just was. Each sign-in
 * keeps its own slot in this tab's session storage — Google and GitHub of the same person apart, like drafts — so it
 * survives closing the inbox and reloading the page, and dies with the tab. A row holds the thread's ids, the diagram
 * title, the place the question was asked about and the moment of the activity: never any message text, and nothing here
 * is sent to the service. At most 20 threads for 30 days per sign-in, cut every time they are written or read.
 */

const HISTORY_KEY = 'sruja:discussionHistory'
const HISTORY_KEEP = 20
const HISTORY_DAYS = 30
const DAY = 86_400_000

/** Where one read discussion stands: the ids to reopen it, what it was about, and when it last moved. */
export type HistoryEntry = { link: string; thread: string; title: string; words: string; at: string; messages: number }

const placeOf = (one: HistoryEntry) => `${one.link}:${one.thread}`

const isEntry = (value: unknown): value is HistoryEntry =>
  isRecord(value) && [value.link, value.thread, value.title, value.words, value.at].every(isText) && isNumber(value.messages)

/** The slot of one sign-in, named by the owner: another account, or the other provider's sign-in of the same person, gets a slot of its own. */
const historyKeyOf = (owner: string): string => `${HISTORY_KEY}:${owner}`

/** The rows this sign-in kept, read back and left as they stand; nothing where nobody is signed in or the storage cannot be read. */
const keptOf = (): HistoryEntry[] => {
  const owner = currentDraftOwner()
  if (owner === undefined) return []
  try {
    const kept: unknown = JSON.parse(tabStorage()?.getItem(historyKeyOf(owner)) ?? 'null')
    const rows = isRecord(kept) && kept.uid === owner && Array.isArray(kept.threads) ? kept.threads : []
    return rows.filter(isEntry)
  } catch {
    return []
  }
}

const store = (owner: string, threads: HistoryEntry[]): void => {
  try {
    tabStorage()?.setItem(historyKeyOf(owner), JSON.stringify({ uid: owner, threads }))
  } catch {
    // Full or closed storage: the history stands as it was, and the reading of discussions is not disturbed.
  }
}

/** One row per thread, the newest activity winning, each row stripped to the six fields it may hold; then only what moved in the last 30 days, the newest 20 of it, newest first. */
const cut = (threads: readonly HistoryEntry[]): HistoryEntry[] => {
  const oldest = Date.now() - HISTORY_DAYS * DAY
  const byThread = new Map<string, HistoryEntry>()
  for (const one of threads) {
    if (!isEntry(one)) continue
    const row = { link: one.link, thread: one.thread, title: one.title, words: one.words, at: one.at, messages: one.messages }
    const held = byThread.get(placeOf(row))
    if (held === undefined || Date.parse(row.at) > Date.parse(held.at)) byThread.set(placeOf(row), row)
  }
  return [...byThread.values()].filter((one) => Date.parse(one.at) >= oldest).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, HISTORY_KEEP)
}

/** Adds the threads that were just read, one row per thread with the newest activity, and cuts the rest to 20 threads of 30 days. */
export function recordReadThreads(threads: readonly HistoryEntry[]): void {
  const owner = currentDraftOwner()
  if (owner === undefined || threads.length === 0) return
  store(owner, cut([...keptOf(), ...threads]))
}

/** The discussions this account recently read, the newest activity first, cut again as they are read. */
export function readHistory(): HistoryEntry[] {
  return currentDraftOwner() === undefined ? [] : cut(keptOf())
}