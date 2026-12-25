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
  /** Records the version the service just accepted from this page, so the link is not said to stand at the one before it. */
  noteTeamPublish: (openId: string, share: string, head: TeamHead) => void
  /** Forgets what was known, when the diagram it was asked about is no longer open. */
  clear: () => void
}

/** When the head was last asked, so the asks stay at most one to a minute for the whole page. */
let lastCheck: number | null = null
/** The open diagram and its link the last ask stood for, so another diagram or another link starts the asking afresh. */
let askedFor: string | null = null
/** Goes up with each publish from this page, so an ask can tell that one was accepted while it waited. */
let publishes = 0

const askKey = (openId: string, share: string): string => JSON.stringify([openId, share])

export const useTeamHead = create<TeamHeadState>((set, get) => ({
  head: null,
  clear: () => {
    askedFor = null
    lastCheck = null
    set({ head: null })
  },
  noteTeamPublish: (openId, share, head) => {
    publishes += 1
    askedFor = askKey(openId, share)
    lastCheck = Date.now()
    set({ head })
  },
  ask: async (openId, share) => {
    const key = askKey(openId, share)
    // Another diagram or link is what the answer is about: nothing known of the last link stands.
    if (askedFor !== null && askedFor !== key) {
      askedFor = null
      lastCheck = null
      set({ head: null })
    }
    if (!headCheckDue(lastCheck, Date.now())) return
    // Where nobody is signed in, an ask would wake Firebase for nothing: the head wants a token.
    if (firebaseAuth().current() === null) return
    lastCheck = Date.now()
    askedFor = key
    const publishesBefore = publishes
    const token = await firebaseAuth().idToken()
    if (!token) return
    const asked = await fetchTeamHead(share, token)
    // The answer belongs to the diagram it was asked for: one that lands after another diagram was
    // opened — or after what was known was cleared — says nothing here.
    if (askedFor !== key) return
    // A publish was accepted while this ask waited: only a version newer than that one is news.
    const known = get().head
    if (publishes !== publishesBefore && known !== null && !(asked.ok && asked.value.version > known.version)) return
    // A link that says nothing any more (it may have run out) is taken as no news, not as an old one held on to.
    set({ head: asked.ok ? asked.value : null })
  },
}))
