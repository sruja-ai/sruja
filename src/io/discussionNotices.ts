import { isNumber, isRecord, isText } from '../model/guards.ts'
import type { Notice, NoticeList, NoticesRead } from './linkNotices.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

function isNotice(value: unknown): value is Notice {
  return isRecord(value) && [value.link, value.title, value.thread, value.words, value.by, value.at].every(isText) &&
    (value.preview === undefined || isText(value.preview)) &&
    (value.kind === 'question' || value.kind === 'reply') && isNumber(value.messages)
}

/** Reads the discussions that wait for this person, the newest first. */
export async function fetchNotices(token: string): Promise<Reply<NoticeList>> {
  const response = await askShareServiceFor('/me/notices', { headers: { Authorization: `Bearer ${token}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response), status: response.status }
  const body: unknown = await response.json().catch(() => null)
  return isRecord(body) && Array.isArray(body.notices) && body.notices.every(isNotice) ? { ok: true, value: { notices: body.notices } } : { ok: false, reason: 'bad-answer' }
}

/** Marks threads as read up to the messages this person was shown. */
export async function sendNoticesRead(read: NoticesRead, token: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(
    '/me/notices/read',
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(read) },
    WAIT_ASK,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response), status: response.status }
}
