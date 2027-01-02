import type { FeedbackActor, FeedbackEvent, FeedbackMessage, FeedbackTask, FeedbackThread } from '../../src/io/linkFeedback.ts'
import { mayComment, mayPublish, type Person } from './accessRules.ts'
import type { ShareRecord, TaskSummary } from './records.ts'
import { belongsTo, madeFor, when } from './shareDocs.ts'

type StoredActor = FeedbackActor & { uid: string }
export type StoredThread = Pick<FeedbackThread, 'version' | 'anchor' | 'words' | 'resolved'> & {
  messages: (FeedbackMessage & StoredActor)[]
  changed?: StoredActor
  followUp?: StoredActor & { revision: number; task: FeedbackTask | null }
  events?: FeedbackEvent[]
  omittedEvents?: number
}

export function taskSummary(thread: StoredThread): TaskSummary | null {
  const task = thread.followUp?.task
  return !thread.resolved && task ? { version: thread.version, owner: task.owner, due: task.due } : null
}

export const threadData = (link: ShareRecord, thread: StoredThread) =>
  madeFor(link, {
    // Written atomically with every edit. Null means no open task. Missing means an older writer.
    openTask: taskSummary(thread),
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
  const { version, anchor, words, resolved, messages, changed, followUp, events, omittedEvents } = thread
  return {
    id, version, anchor, words, resolved,
    messages: messages.map(({ by, at, text }) => ({ by, at, text })),
    ...(changed ? { changed: { by: changed.by, at: changed.at } } : {}),
    ...(followUp ? { followUp: { by: followUp.by, at: followUp.at, revision: followUp.revision, task: followUp.task } } : {}),
    ...(events?.length ? { events } : {}),
    ...(omittedEvents ? { omittedEvents } : {}),
    canResolve: Boolean(person.email) && mayComment(link, person.uid) && mayResolve(thread, link, person.uid, now),
    ...(followUp?.task && !resolved ? { latestVersion: link.version ?? 1 } : {}),
    current: version === (link.version ?? 1),
    inHistory: history.has(version),
  }
}
