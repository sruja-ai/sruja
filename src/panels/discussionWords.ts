import type { FeedbackAnchor, FeedbackThread } from '../io/linkFeedback.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import type { Refusal } from '../io/shareRequest.ts'

const KINDS: Record<FeedbackAnchor['kind'], string> = { link: '', diagram: 'Diagram', block: 'Block', connection: 'Connection', question: 'Review question' }

/** What a thread is about and the version it was asked on, such as "Connection · Version 2, the latest". */
export function placeOf({ anchor, version, current, inHistory }: FeedbackThread): string {
  const which = current ? 'the latest' : inHistory ? 'an earlier one' : 'no longer in the history'
  return [KINDS[anchor.kind], `Version ${version}, ${which}`].filter(Boolean).join(' · ')
}

/** What the button that opens the thread's version says. */
export const openWords = ({ anchor, version }: FeedbackThread): string => (anchor.kind === 'link' ? `Open version ${version}` : `Show in version ${version}`)

const MESSAGE_LIMIT = 1000
const MAY_HAVE_BEEN_SENT: readonly Refusal[] = ['no-answer', 'bad-answer', 'unknown']

/** Whether the service would take this message: some text, up to 1,000 characters. */
export function fitsMessage(text: string): boolean {
  const { length } = Array.from(text.trim())
  return length > 0 && length <= MESSAGE_LIMIT
}

/** Why a message was not sent, or may not have been, and what to do next. */
export function sendRefusalWords(reason: Refusal, status?: number): string {
  if (MAY_HAVE_BEEN_SENT.includes(reason)) return 'There was no clear answer, so this may not have been sent. Look for it in the discussion before you send it again.'
  if (reason === 'setup') return 'Writing in discussions is switched off for now. Nothing was sent.'
  if (reason === 'often') return 'That is many messages in a minute. Nothing was sent. Wait a moment, then send it again.'
  if (status === 409) return 'This link, or what you are writing about, has changed, so nothing was sent. Check who can open the link before you send it again.'
  if (reason === 'word' && status === 403) return 'This account cannot do that here. Nothing was sent.'
  return shareRefusalReason(reason, 'open')
}

/** Why no question can be asked about a version that came and could not be read. */
export const unreadableVersionWords = (version: number): string => `Version ${version} could not be read here, so you cannot ask about it now. Reload the page, then try again.`

/** Why a thread was not resolved or reopened, or may not have been. */
export const stateRefusalWords = (reason: Refusal, status?: number): string =>
  MAY_HAVE_BEEN_SENT.includes(reason) ? 'There was no clear answer, so this may not have been done. Check again to see.' : sendRefusalWords(reason, status)
