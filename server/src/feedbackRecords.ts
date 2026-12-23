import type { FeedbackRequest } from '../../src/io/linkFeedback.ts'
import type { Person } from './accessRules.ts'
import { liveThread, mayResolve, threadData, visibleThread, type StoredThread } from './feedbackDocs.ts'
import { isThreadId, REPLY_LIMIT, targetWords, THREAD_LIMIT } from './feedbackRules.ts'
import type { FeedbackResult, ShareRecord } from './records.ts'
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

  /** A publish after expiry cannot revive messages still awaiting TTL cleanup. */
  const renew = async (tx: ShareTransaction, rows: ThreadDoc[], link: ShareRecord, now: Date, expiresAt: Date) => {
    const kept: string[] = []
    for (const row of rows) {
      if (!belongsTo(link, row.data.linkMadeAt, undefined)) continue
      if (link.expiresAt <= now || !liveThread(link, row.data, now)) await tx.delete(row.doc)
      else {
        kept.push(row.id)
        await tx.set(row.doc, { ...row.data, expiresAt })
      }
    }
    return kept.length ? { threadIds: kept } : {}
  }

  async function diagramOf(tx: ShareTransaction, link: ShareRecord, version: number): Promise<string | undefined> {
    const latest = link.version ?? 1
    if (version === latest) return link.diagramJson
    if (version > latest) return undefined
    const old = (await tx.get(versions.doc(String(version)))).data?.()
    if (old?.n === version && belongsTo(link, old.linkMadeAt, old.publishedAt) && typeof old.diagramJson === 'string') return old.diagramJson
    return undefined
  }

  /** Called only inside the transaction that checks the current link and its reader. */
  async function feedback(tx: ShareTransaction, link: ShareRecord, data: Fields, person: Person, now: Date, asked?: FeedbackRequest): Promise<FeedbackResult> {
    const ids = threadIds(data)
    if (!asked) {
      if (!ids.length) return { threads: [] }
      // Project only history metadata. The link read in this transaction guards against a concurrent publish.
      const history = await versions.select('n', 'linkMadeAt', 'publishedAt').where('n', '<=', link.version ?? 1).get()
      const kept = new Set(history.docs.map((doc) => doc.data()).filter((row) => belongsTo(link, row.linkMadeAt, row.publishedAt)).map((row) => Number(row.n)))
      const rows = await readAll(tx, data)
      return { threads: rows.flatMap((row) => liveThread(link, row.data, now)
        ? [visibleThread(JSON.parse(String(row.data.thread)), row.id, link, person.uid, now, kept)] : []) }
    }

    const actor = { uid: person.uid, by: person.email, at: now.toISOString() }
    if (asked.action === 'start') {
      if (ids.length >= THREAD_LIMIT) return { error: 'threads-full' }
      const diagram = await diagramOf(tx, link, asked.version)
      const words = diagram && await targetWords(diagram, asked.anchor)
      if (!words) return { error: 'feedback-target' }
      const thread = { anchor: asked.anchor, words, version: asked.version, messages: [{ ...actor, text: asked.text }], resolved: false }
      const threadId = crypto.randomUUID()
      await tx.set(db.collection('shares').doc(id), { ...data, threadIds: [...ids, threadId] })
      await tx.set(threads.doc(threadId), threadData(link, thread))
      return { id: threadId }
    }

    if (!ids.includes(asked.id)) return { error: 'feedback-missing' }
    const doc = threads.doc(asked.id)
    const row = (await tx.get(doc)).data?.()
    if (!liveThread(link, row, now)) return { error: 'feedback-missing' }
    const thread: StoredThread = JSON.parse(String(row.thread))
    if (asked.action === 'reply') {
      if (thread.messages.length - 1 >= REPLY_LIMIT) return { error: 'replies-full' }
      thread.messages.push({ ...actor, text: asked.text })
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
  return { readAll, renew, feedback }
}
