import { NOTICE_LIMIT, NOTICE_PREVIEW_MAX, type Notice, type NoticeKind, type NoticesRead } from '../../src/io/linkNotices.ts'
import { SHARE_ID } from '../../src/io/shareProtocol.ts'
import { mayRead } from './accessRules.ts'
import { liveThread, type StoredThread } from './feedbackDocs.ts'
import { isThreadId } from './feedbackRules.ts'
import type { ShareRecord, ShareSummary } from './records.ts'
import { isChangedSince, type ShareDb, type ShareDoc, type ShareTransaction } from './shareDb.ts'
import { readJson, SUMMARY_FIELDS, summaryOf } from './shareDocs.ts'

/*
 * Each thread that waits for a person is a document of its own, `notices/{uid}/waiting/{thread}`. Messages to one person
 * at the same moment then write different documents, and none of them has to wait for another. It names the link and the
 * thread by id only. Titles, words and addresses are read from the link and the thread each time, after access is
 * checked, so nothing here needs to change when someone loses access or a link stops.
 */

const KEPT_FOR = 90 * 24 * 60 * 60 * 1000
/** Most entries read for one list. It is above `NOTICE_LIMIT`, so entries the person cannot be shown do not hide the ones behind them. */
const READ_LIMIT = 5 * NOTICE_LIMIT
const THREAD_FIELDS = ['thread', 'linkMadeAt', 'expiresAt']

type Fields = Record<string, unknown>
/** `messages` is how many the thread held with the message this is about. It only grows, so unlike a time it tells for sure what a person has seen. */
type Entry = { thread: string; link: string; kind: NoticeKind; messages: number }

const waitingFor = (db: ShareDb, uid: string) => db.collection(`notices/${uid}/waiting`)

/** Returns nothing for an entry that cannot be read, so the others are still listed. */
function entryOf(thread: string, { link, kind, messages }: Fields): Entry | null {
  if (!isThreadId(thread) || typeof link !== 'string' || !SHARE_ID.test(link) || (kind !== 'question' && kind !== 'reply')) return null
  return typeof messages === 'number' && Number.isSafeInteger(messages) && messages > 0 ? { thread, link, kind, messages } : null
}

/**
 * Adds a message to what waits for these people, in the transaction that saves it. Nothing is read first: a read would
 * hold the document, and messages to the same person would then refuse each other. Someone who may not read the link now is
 * left out, and so is an account id that names no document.
 */
export async function writeNotices(tx: ShareTransaction, db: ShareDb, link: ShareRecord, uids: readonly string[], { thread, kind, messages }: Omit<Entry, 'link'>, now: Date): Promise<void> {
  const expiresAt = new Date(now.getTime() + KEPT_FOR)
  for (const uid of new Set(uids)) {
    if (uid === '' || uid.includes('/') || !mayRead(link, uid)) continue
    await tx.set(waitingFor(db, uid).doc(thread), { link: link.id, kind, messages, expiresAt })
  }
}

/**
 * The words of the message that triggered a notice, as one short line of plain text: whitespace runs collapsed, cut at
 * `NOTICE_PREVIEW_MAX` code points with an ellipsis. Nothing where no words were kept, so the reader falls back to the
 * place the question was asked about. The words stay out of the notice documents; this reads them from the thread like
 * the title and the address do.
 */
function previewOf(text: unknown): string | undefined {
  if (typeof text !== 'string') return undefined
  const collapsed = text.replace(/\s+/gu, ' ').trim()
  if (collapsed === '') return undefined
  const points = Array.from(collapsed)
  return points.length <= NOTICE_PREVIEW_MAX ? collapsed : points.slice(0, NOTICE_PREVIEW_MAX - 1).join('') + '…'
}

/** Returns nothing for a thread whose data cannot be read, so the others are still listed. */
function noticeOf({ kind, messages, thread: id }: Entry, link: ShareSummary, data: Fields): Notice[] {
  const thread = readJson(data.thread) as Partial<StoredThread> | null
  const message = thread?.messages?.[messages - 1]
  if (!thread || !message) return []
  return [{ link: link.id, title: link.title, thread: id, kind, words: String(thread.words ?? ''), preview: previewOf(message.text), by: message.by, at: message.at, messages }]
}

/** Deletes an entry unless it is about a message the person was not shown. A reply can arrive after the read, so the delete holds only for what was read. */
async function deleteRead(doc: ShareDoc, shown: number): Promise<void> {
  for (let tries = 0; tries < 3; tries += 1) {
    const kept = await doc.get()
    if (!kept.exists || Number(kept.data?.()?.messages) > shown) return
    try {
      await doc.delete({ lastUpdateTime: kept.updateTime })
      return
    } catch (error) {
      if (!isChangedSince(error)) throw error
    }
  }
}

export function noticeRecords(db: ShareDb, clock: () => Date) {
  return {
    async noticesFor(uid: string, mayOpen: (link: ShareSummary) => Promise<boolean>): Promise<Notice[]> {
      const now = clock()
      const waiting = waitingFor(db, uid)
      // Every entry is kept equally long, so the last to expire is the newest. One field, so Firestore's own index answers it.
      const { docs } = await waiting.where('expiresAt', '>', now).orderBy('expiresAt', 'desc').limit(READ_LIMIT).get()
      const entries = docs.map((one) => entryOf(one.id, one.data())).filter((one) => one !== null)
      if (!entries.length) return []
      const shares = [...new Set(entries.map((one) => one.link))].map((id) => db.collection('shares').doc(id))
      const links = new Map((await db.getAll(...shares, { fieldMask: SUMMARY_FIELDS })).map((row) => {
        const data = row.data()
        return [row.id, data && summaryOf(row.id, data)]
      }))
      const isLive = (entry: Entry) => (links.get(entry.link)?.expiresAt ?? now) > now
      const ended = entries.filter((entry) => !isLive(entry))
      const live = entries.filter(isLive)
      const opened = new Map<string, boolean>()
      const notices: Notice[] = []
      for (let from = 0; from < live.length && notices.length < NOTICE_LIMIT; from += NOTICE_LIMIT) {
        const open: { entry: Entry; link: ShareSummary }[] = []
        for (const entry of live.slice(from, from + NOTICE_LIMIT)) {
          const link = links.get(entry.link)!
          if (!opened.has(link.id)) opened.set(link.id, await mayOpen(link))
          // Access can come back, so an entry of a link that is only closed to this person is kept.
          if (opened.get(link.id)) open.push({ entry, link })
        }
        if (!open.length) continue
        const threads = await db.getAll(...open.map(({ entry }) => db.collection(`shares/${entry.link}/threads`).doc(entry.thread)), { fieldMask: THREAD_FIELDS })
        const byId = new Map(threads.map((row) => [row.id, row.data()]))
        for (const { entry, link } of open) {
          const data = byId.get(entry.thread)
          if (!liveThread(link, data, now)) ended.push(entry)
          else notices.push(...noticeOf(entry, link, data))
        }
      }
      // A thread never comes back once it or its link has ended, so nothing can be written to these entries meanwhile.
      // The list does not depend on this: what is not deleted now is found again by the next request.
      await Promise.allSettled(ended.map((entry) => waiting.doc(entry.thread).delete()))
      return notices.slice(0, NOTICE_LIMIT)
    },
    async markNoticesRead(uid: string, { threads }: NoticesRead): Promise<void> {
      const waiting = waitingFor(db, uid)
      await Promise.all(threads.map(({ id, messages }) => deleteRead(waiting.doc(id), messages)))
    },
  }
}
