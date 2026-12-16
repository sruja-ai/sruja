import { create } from 'zustand'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { fetchTeamHead } from '../io/share.ts'
import type { TeamHead } from '../io/share.ts'

/*
 * How far the team link of the open diagram has come, asked at most once a minute and shared by
 * everything that wants to say it: the newer-version bar and the line under the name both read it
 * here, so a page asks its link's head once, however many places say the answer.
 */

/** How long to leave a link alone between asks after its head: a minute. */
export const A_MINUTE = 60_000

/** Whether the head of a link is to be asked for again: never asked yet, or the minute since the last ask has gone by. */
export function headCheckDue(last: number | null, now: number, gap = A_MINUTE): boolean {
  return last === null || now - last >= gap
}

type TeamHeadState = {
  /** How far the link has come, as the last ask said. Null where it has not been asked, or said nothing. */
  head: TeamHead | null
  /** Asks the head of the open diagram's link, unless the minute since the last ask has not gone by. */
  ask: (openId: string, share: string) => Promise<void>
  /** Forgets what was known, when the diagram it was asked about is no longer open. */
  clear: () => void
}

/** When the head was last asked, so the asks stay at most one to a minute for the whole page. */
let lastCheck: number | null = null
/** The open diagram the last ask stood for, so another diagram starts the asking afresh. */
let askedFor: string | null = null

export const useTeamHead = create<TeamHeadState>((set) => ({
  head: null,
  clear: () => {
    askedFor = null
    lastCheck = null
    set({ head: null })
  },
  ask: async (openId, share) => {
    // Another diagram is what the answer is about: nothing known of the last one's link stands.
    if (askedFor !== null && askedFor !== openId) {
      askedFor = null
      lastCheck = null
      set({ head: null })
    }
    if (!headCheckDue(lastCheck, Date.now())) return
    // Where nobody is signed in, an ask would wake Firebase for nothing: the head wants a token.
    if (firebaseAuth().current() === null) return
    lastCheck = Date.now()
    askedFor = openId
    const token = await firebaseAuth().idToken()
    if (!token) return
    const asked = await fetchTeamHead(share, token)
    // The answer belongs to the diagram it was asked for: one that lands after another diagram was
    // opened — or after what was known was cleared — says nothing here.
    if (askedFor !== openId) return
    // A link that says nothing any more (it may have run out) is taken as no news, not as an old one held on to.
    set({ head: asked.ok ? asked.value : null })
  },
}))
