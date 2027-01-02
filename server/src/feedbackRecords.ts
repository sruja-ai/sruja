import type { FeedbackEvent, FeedbackRequest } from '../../src/io/linkFeedback.ts'
import { mayComment, type Person } from './accessRules.ts'
import { liveThread, mayResolve, taskSummary, threadData, visibleThread, type StoredThread } from './feedbackDocs.ts'
import { isThreadId, REPLY_LIMIT, targetWords, THREAD_LIMIT } from './feedbackRules.ts'
import type { FeedbackResult, ShareRecord } from './records.ts'
import { writeNotices } from './noticeRecords.ts'
import { belongsTo } from './shareDocs.ts'
import type { ShareDb, ShareDoc, ShareTransaction } from './shareDb.ts'

type Fields = Record<string, unknown>
type ThreadDoc = { id: string; doc: ShareDoc; data: Fields }

function recordEvent(thread: StoredThread, event: FeedbackEvent) {
  const previous = thread.followUp
  const events = thread.events ?? (previous ? [{
    action: 'follow-up' as const, by: previous.by, at: previous.at, revision: previous.revision, task: previous.task,
  }] : [])
  events.push(event)
  const excess = events.length - 25
  if (excess > 0) thread.omittedEvents = (thread.omittedEvents ?? 0) + excess
  thread.events = events.slice(-25)
}

// The bounded list on the link serializes starts and lets a renewal update every expiry in the same transaction.
function threadIds(data: Fields): string[] {
  const ids = data.threadIds
  if (ids === undefined) return []
  if (!Array.isArray(ids) || ids.length > THREAD_LIMIT || !ids.every(isThreadId)) throw new Error('Invalid thread ids')
  return ids
}

export function feedbackRecords(db: ShareDb, id: string) {
  const threads = db.collection(`shares/${id}/threads`)
  const versions = () => db.collection(`shares/${id}/versions`)

  const readAll = async (tx: ShareTransaction, data: Fields): Promise<ThreadDoc[]> => {
    const rows = await Promise.all(threadIds(data).map(async (id) => {
      const doc = threads.doc(id)
      const kept = (await tx.get(doc)).data?.()
      return kept ? { id, doc, data: kept } : null
    }))
    return rows.filter((row) => row !== null)
  }

  // A portfolio can span 200 links with 100 threads each. Fetch no messages or version history
  // for a task scan unless a live thread predates the summary field.
  async function openTasks(tx: ShareTransaction, link: ShareRecord, ids: string[], now: Date) {
    if (!ids.length) return []
    const rows = await tx.getAll(...ids.map(id => threads.doc(id)), { fieldMask: ['linkMadeAt', 'expiresAt', 'openTask'] })
    const summaries = new Map<string, unknown>()
    const legacy = []
    for (const row of rows) {
      const fields = row.data()
      if (!liveThread(link, fields, now)) continue
      if (fields.openTask === undefined) legacy.push(threads.doc(row.id))
      else summaries.set(row.id, fields.openTask)
    }
    // Bound the size of each fallback batch. Older threads can contain 20 replies apiece.
    for (let i = 0; i < legacy.length; i += 10) {
      const old = await tx.getAll(...legacy.slice(i, i + 10), { fieldMask: ['thread'] })
      for (const row of old) summaries.set(row.id, taskSummary(JSON.parse(String(row.data()?.thread))))
    }
    const tasks = []
    for (const id of ids) {
      if (!summaries.has(id)) continue
      const summary = summaries.get(id)
      if (summary === null) continue
      // Never spread stored fields into a response, even when a different writer added them.
      const { owner, due, version } = summary as Fields
      if (typeof owner !== 'string' || !owner.trim() || typeof due !== 'string' ||
        typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) throw new Error('Invalid task summary')
      tasks.push({ thread: id, version, owner, due })
    }
    return tasks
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
    const old = (await tx.get(versions().doc(String(version)))).data?.()
    if (old?.n === version && belongsTo(link, old.linkMadeAt, old.publishedAt) && typeof old.diagramJson === 'string') return old.diagramJson
    return undefined
  }

  /**
   * Called only inside the transaction that checks the current link and its reader. With `tellPeople`, the notices of a new
   * message are written in that transaction too, so a message is never kept without them.
   */
  async function feedback(tx: ShareTransaction, link: ShareRecord, data: Fields, person: Person, now: Date, asked?: FeedbackRequest | 'tasks', tellPeople = false, threadId?: string): Promise<FeedbackResult> {
    const ids = threadIds(data)
    const linkMadeAt = link.createdAt.toISOString()
    if (asked === 'tasks') return { tasks: await openTasks(tx, link, ids, now) }
    const writable = Boolean(person.email) && mayComment(link, person.uid)
    if (asked && !writable) return { error: 'feedback-role' }
    if (!asked) {
      const permissions = writable ? {} : { canComment: false }
      if (!ids.length) return { linkMadeAt, ...permissions, threads: [] }
      // Project only history metadata. The link read in this transaction guards against a concurrent publish.
      const history = await versions().select('n', 'linkMadeAt', 'publishedAt').where('n', '<=', link.version ?? 1).get()
      const kept = new Set(history.docs.map((doc) => doc.data()).filter((row) => belongsTo(link, row.linkMadeAt, row.publishedAt)).map((row) => Number(row.n)))
      const rows = await readAll(tx, data)
      return { linkMadeAt, ...permissions, threads: rows.flatMap((row) => liveThread(link, row.data, now)
        ? [visibleThread(JSON.parse(String(row.data.thread)), row.id, link, person, now, kept)] : []) }
    }

    const tell = async (uids: string[], told: Parameters<typeof writeNotices>[4]) => {
      if (tellPeople) await writeNotices(tx, db, link, uids.filter((uid) => uid !== person.uid), told, now)
    }
    const actor = { uid: person.uid, by: person.email, at: now.toISOString() }
    if (asked.action === 'start') {
      // The id can belong to a later link with other readers. A thread id already belongs to one link.
      if (asked.linkMadeAt !== linkMadeAt) return { error: 'feedback-missing' }
      if (!threadId) throw new Error('Missing thread id')
      if (ids.includes(threadId)) return { id: threadId }
      const diagram = await diagramOf(tx, link, asked.version)
      const words = diagram && targetWords(diagram, asked.anchor)
      if (!words) return { error: 'feedback-target' }
      const kept = ids.length === THREAD_LIMIT ? await makeRoom(tx, data, link, now) : ids
      if (kept.length === THREAD_LIMIT) return { error: 'threads-full' }
      const thread = { anchor: asked.anchor, words, version: asked.version, messages: [{ ...actor, text: asked.text }], resolved: false }
      tx.update(db.collection('shares').doc(id), { threadIds: [...kept, threadId] })
      await tx.set(threads.doc(threadId), threadData(link, thread))
      await tell([link.ownerUid], { thread: threadId, kind: 'question', messages: 1 })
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
      await tell(thread.messages.map((one) => one.uid), { thread: asked.id, kind: 'reply', messages: thread.messages.length })
    } else if (asked.action === 'follow-up') {
      if (!mayResolve(thread, link, person.uid, now) || thread.resolved) return { error: 'feedback-role' }
      const revision = thread.followUp?.revision ?? 0
      if (asked.revision !== revision) return { error: 'feedback-stale' }
      recordEvent(thread, { by: actor.by, at: actor.at, action: 'follow-up', revision: revision + 1, task: asked.task })
      thread.followUp = { ...actor, revision: revision + 1, task: asked.task }
    } else {
      if (!mayResolve(thread, link, person.uid, now)) return { error: 'feedback-role' }
      const eventCount = (thread.events?.length ?? 0) + (thread.omittedEvents ?? 0)
      if (asked.action === 'verify' && (thread.resolved || !thread.followUp?.task ||
          asked.version !== (link.version ?? 1) || asked.eventCount !== eventCount)) return { error: 'feedback-stale' }
      const resolved = asked.action !== 'reopen'
      if (thread.resolved === resolved) return { id: asked.id }
      thread.resolved = resolved
      thread.changed = actor
      if (thread.followUp) recordEvent(thread, {
        by: actor.by, at: actor.at, action: resolved ? 'resolve' : 'reopen',
        ...(asked.action === 'verify' ? { verification: { version: asked.version, note: asked.note } } : {}),
      })
    }
    await tx.set(doc, threadData(link, thread))
    return { id: asked.id }
  }
  return { metadata, renew, feedback }
}
