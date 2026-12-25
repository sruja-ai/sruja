import { NOTICE_LIMIT, type Notice, type NoticeKind, type NoticesRead } from '../../src/io/linkNotices.ts'
import { mayRead, needsBinding, type Person } from './accessRules.ts'
import { liveThread, type StoredThread } from './feedbackDocs.ts'
import { isThreadId } from './feedbackRules.ts'
import type { ShareRecord, ShareSummary } from './records.ts'
import { fromData, isLive, readJson, summaryOf } from './shareDocs.ts'
import type { ShareDb, ShareTransaction } from './shareRecords.ts'

/*
 * What waits for a person is one document, `notices/{uid}`: the threads they have not read, oldest first, as one JSON
 * string. It names links and threads by id only. Titles, words and addresses are read from the link and the thread each
 * time, after access is checked, so nothing here needs to change when someone loses access or a link stops.
 */

const COLLECTION = 'notices'
const KEPT_FOR = 90 * 24 * 60 * 60 * 1000
/** What a list needs of a link. The diagram body is never asked for. */
const LINK_FIELDS = ['access', 'ownerUid', 'mode', 'title', 'teamDomain', 'days', 'createdAt', 'updatedAt', 'expiresAt']

type Fields = Record<string, unknown>
/** `messages` is how many the thread held with the message this is about. It only grows, so unlike a time it tells for sure what a person has seen. */
type Entry = { link: string; thread: string; kind: NoticeKind; messages: number }

function isEntry(value: unknown): value is Entry {
  if (typeof value !== 'object' || value === null) return false
  const { link, thread, kind, messages } = value as Fields
  return typeof link === 'string' && isThreadId(thread) && (kind === 'question' || kind === 'reply') && Number.isSafeInteger(messages)
}

/** Returns no entries for a document that is missing, has expired or cannot be read: a bad list must never stop a message from being saved. */
function entriesOf(data: Fields | undefined, now: Date): Entry[] {
  if (!data || !isLive(data, now)) return []
  const entries = readJson(data.entries)
  return Array.isArray(entries) ? entries.filter(isEntry) : []
}

/**
 * Reads the notices of the people to tell, and returns the function that adds one entry for each. Firestore takes no read
 * after the first write, so call this before anything is written and the returned function after. Someone who may not
 * read the link now is left out.
 */
export async function openNotices(tx: ShareTransaction, db: ShareDb, link: ShareRecord, uids: Iterable<string>, now: Date) {
  const people = await Promise.all([...new Set(uids)].filter((uid) => mayRead(link, uid)).map(async (uid) => {
    const doc = db.collection(COLLECTION).doc(uid)
    return { doc, entries: entriesOf((await tx.get(doc)).data?.(), now) }
  }))
  return async (told: Pick<Entry, 'thread' | 'kind' | 'messages'>): Promise<void> => {
    const entry: Entry = { link: link.id, ...told }
    for (const { doc, entries } of people) {
      const others = entries.filter((one) => one.thread !== entry.thread)
      await tx.set(doc, { entries: JSON.stringify([...others, entry].slice(-NOTICE_LIMIT)), expiresAt: new Date(now.getTime() + KEPT_FOR) })
    }
  }
}

/**
 * Returns nothing for a thread that has expired or belongs to an earlier link with the same id, which the thread itself
 * records. The same goes for one whose data cannot be read, so the others are still listed.
 */
function noticeOf(entry: Entry, link: ShareRecord, data: Fields | undefined, now: Date): Notice | null {
  if (!liveThread(link, data, now)) return null
  const thread = readJson(data.thread) as Partial<StoredThread> | null
  const message = thread?.messages?.[entry.messages - 1]
  if (!thread || !message) return null
  const { kind, messages } = entry
  return { link: link.id, title: link.title, thread: entry.thread, kind, words: String(thread.words ?? ''), by: message.by, at: message.at, messages }
}

export function noticeRecords(db: ShareDb, clock: () => Date) {
  return {
    async noticesFor(person: Person): Promise<{ link: ShareSummary; notice: Notice }[]> {
      return db.runTransaction(async (tx) => {
        const entries = entriesOf((await tx.get(db.collection(COLLECTION).doc(person.uid))).data?.(), clock()).reverse()
        if (!entries.length) return []
        const shares = [...new Set(entries.map((one) => one.link))].map((id) => db.collection('shares').doc(id))
        const links = new Map((await tx.getAll(...shares, { fieldMask: LINK_FIELDS })).map((row) => [row.id, row.data()]))
        const now = clock()
        const open = entries.flatMap((entry) => {
          const data = links.get(entry.link)
          if (!data) return []
          const link = fromData(entry.link, data)
          if (!mayRead(link, person.uid) && !needsBinding(link, person)) return []
          return [{ entry, link, summary: summaryOf(entry.link, data) }]
        })
        const rows = await Promise.all(open.map(async ({ entry, link, summary }) => {
          const notice = noticeOf(entry, link, (await tx.get(db.collection(`shares/${link.id}/threads`).doc(entry.thread))).data?.(), now)
          return notice ? [{ link: summary, notice }] : []
        }))
        return rows.flat()
      })
    },
    async markNoticesRead(uid: string, { threads }: NoticesRead): Promise<void> {
      const seen = new Map(threads.map((one) => [one.id, one.messages]))
      await db.runTransaction(async (tx) => {
        const doc = db.collection(COLLECTION).doc(uid)
        const data = (await tx.get(doc)).data?.()
        const entries = entriesOf(data, clock())
        const unread = entries.filter((one) => one.messages > (seen.get(one.thread) ?? 0))
        if (unread.length === entries.length) return
        await (unread.length ? tx.set(doc, { ...data, entries: JSON.stringify(unread) }) : tx.delete(doc))
      })
    },
  }
}
