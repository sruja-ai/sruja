import { fetchNotices } from '../io/discussionNotices.ts'
import { ownerOf } from '../io/firebaseAuth.ts'
import type { Refusal } from '../io/shareRequest.ts'
import { withToken } from '../io/withToken.ts'
import { followAccount, signedInAs } from '../state/account.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'

/** Each ask costs the service several reads, so coming back to the tab does not ask every time. */
const ASK_AGAIN_AFTER = 5 * 60_000
/** These say nothing of the right to read, so what was heard before still stands. */
const PASSING: readonly Refusal[] = ['no-answer', 'bad-answer', 'often', 'setup', 'unknown']

/** The ask the current follow keeps for the inbox's retry button, or null while none runs. */
let forceAsk: (() => void) | null = null

/**
 * Asks once now, leaving the five-minute gate aside, for the inbox's retry button. Nothing happens while nobody is
 * signed in or no follow runs.
 */
export function refreshNotices(): void {
  forceAsk?.()
}

/**
 * Keeps the discussions that wait for the signed-in account up to date: asked for as the account becomes known, and when
 * the person comes back to the tab or opens the Library, 5 minutes apart at least. Returns a function that stops it.
 */
export function followNotices(): () => void {
  let owner: string | null = null
  let latestAsk = 0
  let askedAt = 0

  const ask = async () => {
    const thisAsk = ++latestAsk
    askedAt = Date.now()
    const reply = await withToken(fetchNotices)
    // Dropped when another account, or a newer ask, has taken its place.
    if (thisAsk !== latestAsk || reply === null) return
    if (reply.ok) useNotices.getState().show(reply.value.notices)
    else if (!PASSING.includes(reply.reason)) useNotices.getState().show([], reply.reason)
  }
  const askIfDue = () => {
    if (owner !== null && Date.now() - askedAt >= ASK_AGAIN_AFTER) void ask()
  }
  const onReturn = () => {
    if (document.visibilityState === 'visible') askIfDue()
  }

  const stopAuth = followAccount((account) => {
    const next = ownerOf(signedInAs(account))
    if (next === owner) return
    owner = next
    latestAsk++
    useNotices.getState().clear()
    if (owner !== null) void ask()
  })
  const stopUi = useUi.subscribe((ui, before) => {
    if ((ui.library || ui.inbox) && !(before.library || before.inbox)) askIfDue()
  })
  forceAsk = () => {
    if (owner !== null) void ask()
  }
  document.addEventListener('visibilitychange', onReturn)
  return () => {
    latestAsk++
    forceAsk = null
    stopAuth()
    stopUi()
    document.removeEventListener('visibilitychange', onReturn)
  }
}
