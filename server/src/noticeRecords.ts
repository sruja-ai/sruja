import { NOTICE_LIMIT, type Notice, type NoticeKind, type NoticesRead } from '../../src/io/linkNotices.ts'
import { SHARE_ID } from '../../src/io/shareProtocol.ts'
import { mayRead, needsBinding, type Person } from './accessRules.ts'
import { liveThread, type StoredThread } from './feedbackDocs.ts'
import { isThreadId } from './feedbackRules.ts'
import type { ShareRecord, ShareSummary } from './records.ts'
import { isChangedSince, type ShareDb, type ShareDoc, type ShareTransaction } from './shareDb.ts'
import { fromData, readJson, SUMMARY_FIELDS, summaryOf } from './shareDocs.ts'

/*
 * Each thread that waits for a person is a document of its own, `notices/{uid}/waiting/{thread}`. Messages to one person
 * at the same moment then write different documents, and none of them has to wait for another. It names the link and the
 * thread by id only. Titles, words and addresses are read from the link and the thread each time, after access is
 * checked, so nothing here needs to change when someone loses access or a link stops.
 */

const KEPT_FOR = 90 * 24 * 60 * 60 * 1000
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
 * Returns nothing for a thread that has expired or belongs to an earlier link with the same id, which the thread itself
 * records. The same goes for one whose data cannot be read, so the others are still listed.
 */
function noticeOf({ kind, messages, thread: id }: Entry, link: ShareRecord, data: Fields | undefined, now: Date): Notice | null {
  if (!liveThread(link, data, now)) return null
  const thread = readJson(data.thread) as Partial<StoredThread> | null
  const message = thread?.messages?.[messages - 1]
  if (!thread || !message) return null
  return { link: link.id, title: link.title, thread: id, kind, words: String(thread.words ?? ''), by: message.by, at: message.at, messages }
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
    async noticesFor(person: Person): Promise<{ link: ShareSummary; notice: Notice }[]> {
      const now = clock()
      // Every entry is kept equally long, so the last to expire is the newest. One field, so Firestore's own index answers it.
      const { docs } = await waitingFor(db, person.uid).where('expiresAt', '>', now).orderBy('expiresAt', 'desc').limit(NOTICE_LIMIT).get()
      const entries = docs.map((one) => entryOf(one.id, one.data())).filter((one) => one !== null)
      if (!entries.length) return []
      const shares = [...new Set(entries.map((one) => one.link))].map((id) => db.collection('shares').doc(id))
      const links = new Map((await db.getAll(...shares, { fieldMask: SUMMARY_FIELDS })).map((row) => [row.id, row.data()]))
      const open = entries.flatMap((entry) => {
        const data = links.get(entry.link)
        if (!data) return []
        const link = fromData(entry.link, data)
        if (!mayRead(link, person.uid) && !needsBinding(link, person)) return []
        return [{ entry, link, summary: summaryOf(entry.link, data) }]
      })
      if (!open.length) return []
      const threads = await db.getAll(...open.map(({ entry }) => db.collection(`shares/${entry.link}/threads`).doc(entry.thread)), { fieldMask: THREAD_FIELDS })
      const byId = new Map(threads.map((row) => [row.id, row.data()]))
      return open.flatMap(({ entry, link, summary }) => {
        const notice = noticeOf(entry, link, byId.get(entry.thread), now)
        return notice ? [{ link: summary, notice }] : []
      })
    },
    async markNoticesRead(uid: string, { threads }: NoticesRead): Promise<void> {
      const waiting = waitingFor(db, uid)
      await Promise.all(threads.map(({ id, messages }) => deleteRead(waiting.doc(id), messages)))
    },
  }
}
