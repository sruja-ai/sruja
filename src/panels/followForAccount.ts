import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { Refusal, Reply } from '../io/shareRequest.ts'
import { withToken } from '../io/withToken.ts'

/** What the page knows of something the share service tells the signed-in account. `heard` is what was last told, and may stand beside a refusal. `at` is the moment this state was told, absent where nobody has said, so ages are said by one clock where it is known. */
export type Followed<T> = {
  status: 'loading' | 'signed-out' | 'ready' | 'refused'
  heard: T | null
  /** Why the last ask was refused, or null. */
  refusal: Refusal | null
  at?: number
}

/** These say nothing of the right to read, so what was heard before still stands. */
const PASSING: readonly Refusal[] = ['no-answer', 'bad-answer', 'often', 'setup', 'unknown']

/**
 * Asks the service for whoever is signed in, and tells each change of the answer until stopped. Another sign-in starts
 * with nothing on show, and an answer asked for before the change, or before a newer ask, is dropped.
 */
export function followForAccount<T>(fetchFor: (token: string) => Promise<Reply<T>>, tell: (state: Followed<T>) => void): { refresh: () => void; stop: () => void } {
  const auth = firebaseAuth()
  let owner = ownerOf(auth.current())
  let latestAsk = 0
  let heard: T | null = null

  const ask = async () => {
    const thisAsk = ++latestAsk
    tell({ status: 'loading', heard, refusal: null, at: Date.now() })
    const reply = await withToken(fetchFor)
    if (thisAsk !== latestAsk) return
    if (reply === null) {
      heard = null
      tell({ status: 'signed-out', heard, refusal: null, at: Date.now() })
    } else if (reply.ok) {
      heard = reply.value
      tell({ status: 'ready', heard, refusal: null, at: Date.now() })
    } else {
      if (!PASSING.includes(reply.reason)) heard = null
      tell({ status: 'refused', heard, refusal: reply.reason, at: Date.now() })
    }
  }

  const unsubscribe = auth.whenChanged((who) => {
    const next = ownerOf(who)
    if (next === owner) return
    owner = next
    heard = null
    void ask()
  })
  void ask()
  return {
    refresh: () => void ask(),
    stop: () => {
      latestAsk++
      unsubscribe()
    },
  }
}
