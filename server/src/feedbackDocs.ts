import type { FeedbackActor, FeedbackMessage, FeedbackThread } from '../../src/io/linkFeedback.ts'
import { mayPublish, type Person } from './accessRules.ts'
import type { ShareRecord } from './records.ts'
import { belongsTo, madeFor, when } from './shareDocs.ts'

type StoredActor = FeedbackActor & { uid: string }
export type StoredThread = Pick<FeedbackThread, 'version' | 'anchor' | 'words' | 'resolved'> & {
  messages: (FeedbackMessage & StoredActor)[]
  changed?: StoredActor
}

export const threadData = (link: ShareRecord, thread: StoredThread) =>
  madeFor(link, {
    thread: JSON.stringify(thread), expiresAt: link.expiresAt,
    // A full link can pick a replacement without loading every message.
    resolvedAt: thread.resolved ? thread.changed?.at ?? null : null,
  })

export function liveThread(link: ShareRecord, data: Record<string, unknown> | undefined, now: Date): data is Record<string, unknown> {
  return !!data && data.linkMadeAt !== undefined && belongsTo(link, data.linkMadeAt, undefined) && when(data.expiresAt) > now
}

export const mayResolve = (thread: StoredThread, link: ShareRecord, uid: string, now: Date) =>
  thread.messages[0]?.uid === uid || mayPublish(link, uid, now)

/** Keep account ids private. Only the verified address at the time of the action goes to other readers. */
export function visibleThread(thread: StoredThread, id: string, link: ShareRecord, person: Person, now: Date, history: Set<number>): FeedbackThread {
  const { version, anchor, words, resolved, messages, changed } = thread
  return {
    id, version, anchor, words, resolved,
    messages: messages.map(({ by, at, text }) => ({ by, at, text })),
    ...(changed ? { changed: { by: changed.by, at: changed.at } } : {}),
    canResolve: Boolean(person.email) && mayResolve(thread, link, person.uid, now),
    current: version === (link.version ?? 1),
    inHistory: history.has(version),
  }
}
