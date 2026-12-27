import { firebaseAuth } from '../io/firebaseAuth.ts'
import { tabStorage } from '../io/storage.ts'
import { isRecord, isText } from '../model/guards.ts'

/*
 * Messages to a team discussion that are written and not sent yet. They stay in this tab through a reload or a send that
 * did not go through, for the sign-in that wrote them only: the first draft of another account takes their place. Drafts
 * written with GitHub are stored apart, because one account can have both providers.
 */

const DRAFTS_KEY = 'sruja:discussionDrafts'

/** Whose drafts and sends to use: the uid alone for Google, which earlier drafts were stored under, or with the provider. Undefined when nobody is signed in. */
export function currentDraftOwner(): string | undefined {
  const who = firebaseAuth().current()
  return who?.provider ? `${who.uid} ${who.provider}` : who?.uid
}

const draftsKeyOf = (owner: string): string => [DRAFTS_KEY, ...owner.split(' ').slice(1)].join(':')

function draftsOf(owner: string): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(tabStorage()?.getItem(draftsKeyOf(owner)) ?? 'null')
    return isRecord(kept) && kept.uid === owner && isRecord(kept.drafts) ? kept.drafts : {}
  } catch {
    return {}
  }
}

/** Where the draft of a reply to this thread is kept. */
export const replyPlace = (share: string, threadId: string): string => `${share}:${threadId}`

/** The draft kept for this place by the signed-in account, or an empty text. */
export function discussionDraft(place: string): string {
  const owner = currentDraftOwner()
  const draft = owner === undefined ? undefined : draftsOf(owner)[place]
  return isText(draft) ? draft : ''
}

/** Keeps a draft for the signed-in account. An empty text forgets it. */
export function keepDiscussionDraft(place: string, text: string): void {
  const owner = currentDraftOwner()
  if (owner === undefined) return
  const { [place]: _before, ...others } = draftsOf(owner)
  storeDrafts(owner, text === '' ? others : { ...others, [place]: text })
}

/** Forgets the draft this account sent. Text written since, or by another account, stays. */
export function forgetSentDraft(owner: string, place: string, sent: string): void {
  const { [place]: kept, ...others } = draftsOf(owner)
  if (kept === sent) storeDrafts(owner, others)
}

function storeDrafts(owner: string, drafts: Record<string, unknown>): void {
  try {
    tabStorage()?.setItem(draftsKeyOf(owner), JSON.stringify({ uid: owner, drafts }))
  } catch {
    // Full or closed storage: the text stays in its box while the discussion is open.
  }
}
