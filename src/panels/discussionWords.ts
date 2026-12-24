import type { FeedbackAnchor, FeedbackThread } from '../io/linkFeedback.ts'

const KINDS: Record<FeedbackAnchor['kind'], string> = { link: '', diagram: 'Diagram', block: 'Block', connection: 'Connection', question: 'Review question' }

/** What a thread is about and the version it was asked on, such as "Connection · Version 2, the latest". */
export function placeOf({ anchor, version, current, inHistory }: FeedbackThread): string {
  const which = current ? 'the latest' : inHistory ? 'an earlier one' : 'no longer in the history'
  return [KINDS[anchor.kind], `Version ${version}, ${which}`].filter(Boolean).join(' · ')
}

/** What the button that opens the thread's version says. */
export const openWords = ({ anchor, version }: FeedbackThread): string => (anchor.kind === 'link' ? `Open version ${version}` : `Show in version ${version}`)
