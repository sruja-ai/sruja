import { firebaseAuth } from '../io/firebaseAuth.ts'
import { tabStorage } from '../io/storage.ts'
import { isRecord, isText } from '../model/guards.ts'

/*
 * Messages to a team discussion that are written and not sent yet. They stay in this tab through a reload or a send that
 * did not go through, for the account that wrote them only: the first draft of another account takes their place.
 */

const DRAFTS_KEY = 'sruja:discussionDrafts'

function draftsOf(uid: string): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(tabStorage()?.getItem(DRAFTS_KEY) ?? 'null')
    return isRecord(kept) && kept.uid === uid && isRecord(kept.drafts) ? kept.drafts : {}
  } catch {
    return {}
  }
}

/** The draft kept for this place by the signed-in account, or an empty text. */
export function discussionDraft(place: string): string {
  const uid = firebaseAuth().current()?.uid
  const draft = uid === undefined ? undefined : draftsOf(uid)[place]
  return isText(draft) ? draft : ''
}

/** Keeps a draft for the signed-in account. An empty text forgets it. */
export function keepDiscussionDraft(place: string, text: string): void {
  const uid = firebaseAuth().current()?.uid
  if (uid === undefined) return
  const { [place]: _before, ...others } = draftsOf(uid)
  try {
    tabStorage()?.setItem(DRAFTS_KEY, JSON.stringify({ uid, drafts: text === '' ? others : { ...others, [place]: text } }))
  } catch {
    // Full or closed storage: the text stays in its box while the discussion is open.
  }
}
