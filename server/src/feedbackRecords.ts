import type { FeedbackRequest } from '../../src/io/linkFeedback.ts'
import type { Person } from './accessRules.ts'
import { liveThread, mayResolve, threadData, visibleThread, type StoredThread } from './feedbackDocs.ts'
import { isThreadId, REPLY_LIMIT, targetWords, THREAD_LIMIT } from './feedbackRules.ts'
import type { FeedbackResult, ShareRecord } from './records.ts'
import { openNotices } from './noticeRecords.ts'
import { belongsTo } from './shareDocs.ts'
import type { ShareDb, ShareDoc, ShareTransaction } from './shareRecords.ts'

type Fields = Record<string, unknown>
type ThreadDoc = { id: string; doc: ShareDoc; data: Fields }

// The bounded list on the link serializes starts and lets a renewal update every expiry in the same transaction.
function threadIds(data: Fields): string[] {
  const ids = data.threadIds
  if (ids === undefined) return []
  if (!Array.isArray(ids) || ids.length > THREAD_LIMIT || !ids.every(isThreadId)) throw new Error('Invalid thread ids')
  return ids
}

export function feedbackRecords(db: ShareDb, id: string) {
  const threads = db.collection(`shares/${id}/threads`)
  const versions = db.collection(`shares/${id}/versions`)

  const readAll = async (tx: ShareTransaction, data: Fields): Promise<ThreadDoc[]> => {
    const rows = await Promise.all(threadIds(data).map(async (id) => {
      const doc = threads.doc(id)
      const kept = (await tx.get(doc)).data?.()
      return kept ? { id, doc, data: kept } : null
    }))
    return rows.filter((row) => row !== null)
  }

  /** Only the expiry, link identity and last resolution are needed on a full link or a renewal. */
  async function metadata(tx: ShareTransaction, data: Fields): Promise<ThreadDoc[]> {
    const docs = threadIds(data).map((id) => threads.doc(id))
    if (!docs.length) return []
    const rows = await tx.getAll(...docs, { fieldMask: ['expiresAt', 'linkMadeAt', 'resolvedAt'] })
    return rows.flatMap((row) => {
      const fields = row.data()
      return fields ? [{ id: row.id, doc: threads.doc(row.id), data: fields }] : []
    })
  }

  function renew(tx: ShareTransaction, rows: ThreadDoc[], link: ShareRecord | null, now: Date, expiresAt: Date) {
    const kept: string[] = []
    const expired: ShareDoc[] = []
    for (const row of rows) {
      if (!link || !belongsTo(link, row.data.linkMadeAt, undefined)) continue
      if (link.expiresAt <= now || !liveThread(link, row.data, now)) expired.push(row.doc)
      else {
        kept.push(row.id)
        tx.update(row.doc, { expiresAt })
      }
    }
    // The publish drops expired ids atomically. Firestore counts the full size of deletes, so remove
    // those documents separately. TTL can finish cleanup if the service stops after the commit.
    async function cleanup() {
      if (!link) return
      await Promise.allSettled(expired.map((doc) => db.runTransaction(async (tx) => {
        const data = (await tx.get(doc)).data?.()
        if (data && belongsTo(link, data.linkMadeAt, undefined) && !liveThread(link, data, now)) await tx.delete(doc)
      })))
    }
    return { fields: kept.length ? { threadIds: kept } : {}, cleanup }
  }

  /** Server timestamps are UTC ISO strings. On a tie keep the first candidate in creation order. */
  async function makeRoom(tx: ShareTransaction, data: Fields, link: ShareRecord, now: Date): Promise<string[]> {
    const rows = (await metadata(tx, data)).filter((row) => liveThread(link, row.data, now))
    let oldest: ThreadDoc | undefined
    let resolvedAt = ''
    if (rows.length === THREAD_LIMIT) {
      for (const row of rows) {
        const at = row.data.resolvedAt
        if (typeof at === 'string' && (!oldest || at < resolvedAt)) {
          oldest = row
          resolvedAt = at
        }
      }
      if (oldest) await tx.delete(oldest.doc)
    }
    return rows.filter((row) => row !== oldest).map(({ id }) => id)
  }

  async function diagramOf(tx: ShareTransaction, link: ShareRecord, version: number): Promise<string | undefined> {
    const latest = link.version ?? 1
    if (version === latest) return link.diagramJson
    if (version > latest) return undefined
    const old = (await tx.get(versions.doc(String(version)))).data?.()
    if (old?.n === version && belongsTo(link, old.linkMadeAt, old.publishedAt) && typeof old.diagramJson === 'string') return old.diagramJson
    return undefined
  }

  /**
   * Called only inside the transaction that checks the current link and its reader. With `tellPeople`, the notices of a new
   * message are written in that transaction too, so a message is never kept without them.
   */
  async function feedback(tx: ShareTransaction, link: ShareRecord, data: Fields, person: Person, now: Date, asked?: FeedbackRequest, tellPeople = false): Promise<FeedbackResult> {
    const ids = threadIds(data)
    const linkMadeAt = link.createdAt.toISOString()
    if (!asked) {
      if (!ids.length) return { linkMadeAt, threads: [] }
      // Project only history metadata. The link read in this transaction guards against a concurrent publish.
      const history = await versions.select('n', 'linkMadeAt', 'publishedAt').where('n', '<=', link.version ?? 1).get()
      const kept = new Set(history.docs.map((doc) => doc.data()).filter((row) => belongsTo(link, row.linkMadeAt, row.publishedAt)).map((row) => Number(row.n)))
      const rows = await readAll(tx, data)
      return { linkMadeAt, threads: rows.flatMap((row) => liveThread(link, row.data, now)
        ? [visibleThread(JSON.parse(String(row.data.thread)), row.id, link, person, now, kept)] : []) }
    }

    const openFor = (uids: string[]) => openNotices(tx, db, link, tellPeople ? uids.filter((uid) => uid !== person.uid) : [], now)
    const actor = { uid: person.uid, by: person.email, at: now.toISOString() }
    if (asked.action === 'start') {
      // The id can belong to a later link with other readers. A thread id already belongs to one link.
      if (asked.linkMadeAt !== linkMadeAt) return { error: 'feedback-missing' }
      const diagram = await diagramOf(tx, link, asked.version)
      const words = diagram && targetWords(diagram, asked.anchor)
      if (!words) return { error: 'feedback-target' }
      const tell = await openFor([link.ownerUid])
      const kept = ids.length === THREAD_LIMIT ? await makeRoom(tx, data, link, now) : ids
      if (kept.length === THREAD_LIMIT) return { error: 'threads-full' }
      const thread = { anchor: asked.anchor, words, version: asked.version, messages: [{ ...actor, text: asked.text }], resolved: false }
      const threadId = crypto.randomUUID()
      await tx.set(db.collection('shares').doc(id), { ...data, threadIds: [...kept, threadId] })
      await tx.set(threads.doc(threadId), threadData(link, thread))
      await tell({ thread: threadId, kind: 'question', messages: 1 })
      return { id: threadId }
    }

    if (!ids.includes(asked.id)) return { error: 'feedback-missing' }
    const doc = threads.doc(asked.id)
    const row = (await tx.get(doc)).data?.()
    if (!liveThread(link, row, now)) return { error: 'feedback-missing' }
    const thread: StoredThread = JSON.parse(String(row.thread))
    if (asked.action === 'reply') {
      if (thread.messages.length - 1 >= REPLY_LIMIT) return { error: 'replies-full' }
      const tell = await openFor(thread.messages.map((one) => one.uid))
      thread.messages.push({ ...actor, text: asked.text })
      await tell({ thread: asked.id, kind: 'reply', messages: thread.messages.length })
    } else {
      if (!mayResolve(thread, link, person.uid, now)) return { error: 'feedback-role' }
      const resolved = asked.action === 'resolve'
      if (thread.resolved === resolved) return { id: asked.id }
      thread.resolved = resolved
      thread.changed = actor
    }
    await tx.set(doc, threadData(link, thread))
    return { id: asked.id }
  }
  return { metadata, renew, feedback }
}
