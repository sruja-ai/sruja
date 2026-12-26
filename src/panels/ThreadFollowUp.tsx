import { useEffect, useRef, useState } from 'react'
import { followUpDay } from '../io/followUpDay.ts'
import type { FeedbackRequest, FeedbackTask, FeedbackThread } from '../io/linkFeedback.ts'
import './ThreadFollowUp.css'

const blank = (): FeedbackTask => ({ owner: '', due: '', text: '' })
const validDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00`)
  return !Number.isNaN(date.valueOf()) && followUpDay(date) === value
}
export function ThreadFollowUp({ thread, writable, busy, send }: {
  thread: FeedbackThread
  writable: boolean
  busy: boolean
  send: (request: FeedbackRequest) => void
}) {
  const followUp = thread.followUp
  const events = thread.events ?? []
  const [draft, setDraft] = useState<FeedbackTask>(() => followUp?.task ? { ...followUp.task } : blank())
  const [today] = useState(() => followUpDay(new Date()))
  const eventCount = events.length + (thread.omittedEvents ?? 0)
  const [check, setCheck] = useState<{ version: number; eventCount: number; note: string } | null>(null)
  const changed = check && (check.version !== thread.latestVersion || check.eventCount !== eventCount)
  const [editing, setEditing] = useState(false)
  const [stale, setStale] = useState(false)
  const pendingTask = useRef<FeedbackTask | null | undefined>(undefined)
  const revision = useRef({ id: thread.id, value: followUp?.revision ?? 0 })
  useEffect(() => {
    if (revision.current.id === thread.id && revision.current.value !== (followUp?.revision ?? 0) && editing) {
      const task = followUp?.task ?? null
      if (pendingTask.current !== undefined && pendingTask.current?.owner === task?.owner && pendingTask.current?.due === task?.due && pendingTask.current?.text === task?.text) {
        pendingTask.current = undefined
        setEditing(false)
      } else setStale(true)
      revision.current = { id: thread.id, value: followUp?.revision ?? 0 }
      return
    }
    if (editing && revision.current.id === thread.id) return
    revision.current = { id: thread.id, value: followUp?.revision ?? 0 }
    setDraft(followUp?.task ? { ...followUp.task } : blank())
    setEditing(false)
    setStale(false)
  }, [thread.id, followUp?.revision, followUp?.task, editing])
  const overdue = Boolean(!thread.resolved && followUp?.task && followUp.task.due < today)
  const canEdit = writable && thread.canResolve && !thread.resolved
  const valid = draft.owner.trim().length > 0 && draft.owner.length <= 100 && validDate(draft.due) && draft.text.trim().length > 0 && draft.text.length <= 500
  const save = (task: FeedbackTask | null) => {
    setStale(false)
    pendingTask.current = task
    send({ action: 'follow-up', id: thread.id, revision: followUp?.revision ?? 0, task })
  }
  if (!followUp?.task && !canEdit && !editing && !events.length) return null
  return <section className="thread-follow-up" aria-label="Follow-up task">
    <h4>Follow-up</h4>
    {followUp?.task ? <div className={overdue ? 'thread-follow-up__task is-overdue' : 'thread-follow-up__task'}>
      <p><strong>{followUp.task.text}</strong></p>
      <p>Owner: {followUp.task.owner} · Due: <time dateTime={followUp.task.due}>{followUp.task.due}</time>{overdue && ' · Overdue'}</p>
    </div> : <p className="share__note">No follow-up task.</p>}
    {thread.resolved && <p className="share__note">Thread resolved.</p>}
    {stale && <p role="status" className="share__note is-warning">This follow-up changed elsewhere. Copy your edits, then cancel to review the saved task.</p>}
    {canEdit && !editing && !check && <div className="thread-follow-up__actions">
      <button className="button" type="button" disabled={busy} onClick={() => { pendingTask.current = undefined; setDraft(followUp?.task ? { ...followUp.task } : blank()); setEditing(true) }}>{followUp?.task ? 'Edit follow-up' : 'Add follow-up'}</button>
      {followUp?.task && <button className="button" type="button" disabled={busy} onClick={() => save(null)}>Clear follow-up</button>}
      {followUp?.task && thread.latestVersion && <button className="button" type="button" disabled={busy}
        onClick={() => setCheck({ version: thread.latestVersion!, eventCount, note: '' })}>Verify follow-up</button>}
    </div>}
    {canEdit && check && <div className="thread-follow-up__form">
      <label className="field"><span className="field__label">What did you verify on v{check.version}?</span>
        <textarea className="text-input" name="verification-note" rows={3} maxLength={500} disabled={busy}
          value={check.note} onChange={e => setCheck({ ...check, note: e.target.value })} />
      </label>
      <p className="share__note">Everyone with link access can read this note. Resolving leaves version approval unchanged.</p>
      {changed && <p role="status">The version or task changed. Copy your note and cancel to check again.</p>}
      <div className="thread-follow-up__actions">
        <button className="button" type="button" disabled={busy || !!changed || !check.note.trim()}
          onClick={() => send({ action: 'verify', id: thread.id, ...check })}>Verify v{check.version} and resolve</button>
        <button className="button" type="button" disabled={busy} onClick={() => setCheck(null)}>Cancel verification</button>
      </div>
    </div>}
    {canEdit && editing && <div className="thread-follow-up__form">
      <label className="field"><span className="field__label">Owner</span><input name="follow-up-owner" className="text-input" maxLength={100} value={draft.owner} disabled={busy} onChange={event => setDraft({ ...draft, owner: event.target.value })} /></label>
      <label className="field"><span className="field__label">Due date</span><input name="follow-up-due" className="text-input" type="date" value={draft.due} disabled={busy} onChange={event => setDraft({ ...draft, due: event.target.value })} /></label>
      <label className="field"><span className="field__label">Task</span><textarea name="follow-up-task" className="text-input" rows={3} maxLength={500} value={draft.text} disabled={busy} onChange={event => setDraft({ ...draft, text: event.target.value })} /></label>
      <div className="thread-follow-up__actions"><button className="button" type="button" disabled={busy || stale || !valid} onClick={() => save({ ...draft, owner: draft.owner.trim(), text: draft.text.trim() })}>Save follow-up</button><button className="button" type="button" disabled={busy} onClick={() => { setEditing(false); setStale(false); setDraft(followUp?.task ? { ...followUp.task } : blank()) }}>Cancel</button></div>
    </div>}
    {!!events.length && <details className="thread-follow-up__history">
      <summary>Task history</summary>
      {thread.omittedEvents ? <p className="share__note">{thread.omittedEvents} earlier changes omitted.</p> : null}
      <ol>
        {events.map((event, index) => <li key={`${event.at}-${event.action}-${index}`}>
          <p><strong>{event.action === 'follow-up' ? (event.task ? 'Task set' : 'Task cleared') : event.action === 'resolve' ? 'Thread resolved' : 'Thread reopened'}</strong></p>
          <p className="share__note">{event.by} · <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time></p>
          {event.action === 'resolve' && event.verification && <p>Verified on v{event.verification.version} · {event.verification.note}</p>}
          {event.action === 'follow-up' && event.task && <p>Owner: {event.task.owner} · Due: <time dateTime={event.task.due}>{event.task.due}</time><br />{event.task.text}</p>}
        </li>)}
      </ol>
    </details>}
    <p className="share__note">An owner label does not grant access. Setting a task sends no email.</p>
  </section>
}
