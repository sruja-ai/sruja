import { create } from 'zustand'
import type { Notice, NoticesRead } from '../io/linkNotices.ts'
import type { Refusal } from '../io/shareRequest.ts'

type ReadThread = NoticesRead['threads'][number]

type NoticesState = {
  /** The discussions that wait for the signed-in account, the newest first. */
  notices: readonly Notice[]
  /** How many messages of each thread were marked as read, so a list asked for before that does not bring them back. */
  read: ReadonlyMap<string, number>
  /** Why the last ask was refused, when the answer said the notices are gone and not that the service could not be reached. */
  refusal: Refusal | null
  show: (notices: readonly Notice[], refusal?: Refusal | null) => void
  markRead: (threads: readonly ReadThread[]) => void
  /** Forgets everything, for a sign-out or another account. */
  clear: () => void
}

const unread = (notices: readonly Notice[], read: ReadonlyMap<string, number>) => notices.filter((one) => one.messages > (read.get(one.thread) ?? 0))

export const useNotices = create<NoticesState>((set) => ({
  notices: [],
  read: new Map(),
  refusal: null,
  show: (notices, refusal = null) => set((state) => ({ notices: unread(notices, state.read), refusal })),
  markRead: (threads) =>
    set((state) => {
      const read = new Map(state.read)
      for (const { id, messages } of threads) read.set(id, Math.max(messages, read.get(id) ?? 0))
      return { read, notices: unread(state.notices, read) }
    }),
  clear: () => set({ notices: [], read: new Map(), refusal: null }),
}))
